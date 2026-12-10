import tls from "node:tls";

import { getStagingPreviewStatus } from "./api.js";

/**
 * The local-stack warning for a staging host the development certificate does not cover (TR01477).
 *
 * On the local stack a customer-owned `.test` staging host has a certificate only after
 * `devenv/setup-staging-host.sh` regenerates it, and a browser refuses the review link until then. The CLI cannot
 * read the certificate file (it lives in the Taproot checkout), so it asks the host: one TLS handshake with the
 * staging host as the server name, and nothing else is sent, so no credential can leave. Only a hostname
 * mismatch is this warning; an untrusted CA, a refused connection or a timeout says nothing rather than guess.
 */

export const LOCAL_CERTIFICATE_HOST_CODE = "status.local_certificate_host";
const PROBE_TIMEOUT_MS = 3_000;
const TLS_PORT = 443;
const HOSTNAME_MISMATCH = "ERR_TLS_CERT_ALTNAME_INVALID";

/** The reviewed local origins: the stack's own host, or an explicit loopback address. */
export function isLocalStackApi(apiBaseUrl) {
  if (typeof apiBaseUrl !== "string") return false;
  try {
    const { hostname } = new URL(apiBaseUrl);
    return hostname === "app.taproot.test" || hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

/**
 * Whether the host the certificate was asked about is outside it: true only for a hostname mismatch. `connect` is
 * the seam a test points at a loopback server; it receives the host, port and server name to verify, and returns a
 * socket.
 */
function isOutsideCertificate(hostname, connect, timeoutMilliseconds) {
  return new Promise((resolve) => {
    let socket;
    let timer;
    const finish = (outside) => {
      clearTimeout(timer);
      socket?.destroy();
      resolve(outside);
    };
    timer = setTimeout(() => finish(false), timeoutMilliseconds);
    timer.unref?.();
    try {
      socket = connect({ host: hostname, port: TLS_PORT, servername: hostname });
    } catch {
      finish(false);
      return;
    }
    socket.once("secureConnect", () => finish(false));
    socket.once("error", (error) => finish(error?.code === HOSTNAME_MISMATCH));
  });
}

/**
 * The warning for a ready staging URL, or undefined. A probe is made only when the configured API is the local
 * stack and the URL's host is a `.test` host, and it is bounded by a short timeout.
 */
export async function localCertificateWarning({
  apiBaseUrl,
  siteId,
  stagingUrl,
  connect = tls.connect,
  timeoutMilliseconds = PROBE_TIMEOUT_MS,
}) {
  if (!isLocalStackApi(apiBaseUrl) || typeof stagingUrl !== "string") return undefined;
  let hostname;
  try {
    ({ hostname } = new URL(stagingUrl));
  } catch {
    return undefined;
  }
  if (!hostname.endsWith(".test") || !await isOutsideCertificate(hostname, connect, timeoutMilliseconds)) return undefined;
  const command = `devenv/setup-staging-host.sh ${hostname} ${siteId}`;
  return {
    code: LOCAL_CERTIFICATE_HOST_CODE,
    host: hostname,
    message: `The local development certificate does not cover the staging host ${hostname}, so a browser will refuse `
      + `its review link. From the Taproot checkout run '${command}', which adds the host and regenerates the certificate.`,
    command,
  };
}

/**
 * The warnings for a command that has no staging status of its own (`deploy --staging`): reads the authenticated
 * staging status, which names the host whether or not the redirect check can connect to it, and probes that. No
 * request is made off the local stack, and a status that cannot be read says nothing.
 */
export async function stagingCertificateWarnings({ client, siteId, apiBaseUrl, onProgress, connect }) {
  if (!isLocalStackApi(apiBaseUrl)) return [];
  let hosting;
  try {
    hosting = await getStagingPreviewStatus(client, siteId);
  } catch {
    return [];
  }
  if (!hosting.ready) return [];
  const warning = await localCertificateWarning({ apiBaseUrl, siteId, stagingUrl: hosting.stagingUrl, connect });
  if (warning === undefined) return [];
  onProgress(`Warning: ${warning.message}`);
  return [warning];
}
