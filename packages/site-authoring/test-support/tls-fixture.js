import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

/**
 * Real TLS for the local-certificate probe tests (TR01477): a throwaway authority, leaf certificates for chosen
 * names, and loopback servers that present them. The probe's whole behavior is what a handshake reports, so the
 * tests run a real handshake rather than faking the error. Certificates are generated with the `openssl` command
 * line and held in memory, so no key is ever committed.
 */

const AUTHORITY_CONFIG = `[req]
distinguished_name = dn
x509_extensions = ca
prompt = no
[dn]
CN = Taproot test authority
[ca]
basicConstraints = critical,CA:TRUE
keyUsage = critical,keyCertSign,cRLSign
`;

const REQUEST_CONFIG = `[req]
distinguished_name = dn
prompt = no
[dn]
CN = leaf
`;

function openssl(directory, ...args) {
  try {
    execFileSync("openssl", args, { cwd: directory, stdio: "pipe" });
  } catch (error) {
    throw new Error(`The TLS fixture needs the openssl command: ${error.message}`, { cause: error });
  }
}

/** One authority and a leaf per name set, e.g. `{ covered: ["review.test"] }`; each leaf is `{ key, cert }`. */
export function createCertificates(leaves) {
  const directory = mkdtempSync(path.join(os.tmpdir(), "taproot-site-tls-"));
  try {
    writeFileSync(path.join(directory, "ca.cnf"), AUTHORITY_CONFIG);
    writeFileSync(path.join(directory, "leaf.cnf"), REQUEST_CONFIG);
    openssl(
      directory, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2",
      "-config", "ca.cnf",
    );
    const issued = {};
    for (const [label, names] of Object.entries(leaves)) {
      writeFileSync(
        path.join(directory, `${label}.ext`),
        `subjectAltName = ${names.map((name) => `DNS:${name}`).join(",")}\nbasicConstraints = CA:FALSE\n`
          + "keyUsage = digitalSignature,keyEncipherment\nextendedKeyUsage = serverAuth\n",
      );
      openssl(
        directory, "req", "-newkey", "rsa:2048", "-nodes", "-keyout", `${label}.key`, "-out", `${label}.csr`,
        "-config", "leaf.cnf",
      );
      openssl(
        directory, "x509", "-req", "-in", `${label}.csr`, "-CA", "ca.pem", "-CAkey", "ca.key", "-CAcreateserial",
        "-out", `${label}.pem`, "-days", "2", "-extfile", `${label}.ext`,
      );
      issued[label] = {
        key: readFileSync(path.join(directory, `${label}.key`), "utf8"),
        cert: readFileSync(path.join(directory, `${label}.pem`), "utf8"),
      };
    }
    return { authority: readFileSync(path.join(directory, "ca.pem"), "utf8"), ...issued };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function listening(server) {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

/**
 * A loopback TLS server presenting `{ key, cert }`. `received` holds every application byte a client sent after the
 * handshake, and `settled()` resolves once a client has connected and every connection has closed (a client that
 * drops the connection right after its handshake may never complete the server's side of it, so the raw
 * connections are counted), so a test can prove the probe wrote nothing. Close it with `stop()`.
 */
export async function startTlsServer({ key, cert }) {
  const received = [];
  let seen = 0;
  let open = 0;
  const waiters = [];
  const server = tls.createServer({ key, cert }, (socket) => {
    socket.on("data", (chunk) => received.push(chunk));
    socket.on("error", () => {});
  });
  server.on("connection", (socket) => {
    seen += 1;
    open += 1;
    socket.on("error", () => {});
    socket.on("close", () => {
      open -= 1;
      if (open === 0) for (const resolve of waiters.splice(0)) resolve();
    });
  });
  // A client that refuses the certificate drops the connection; that is the point of the test, not a failure.
  server.on("tlsClientError", () => {});
  const port = await listening(server);
  return {
    port,
    received,
    settled: () => seen > 0 && open === 0 ? Promise.resolve() : new Promise((resolve) => waiters.push(resolve)),
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** A loopback server that accepts the connection and never answers, so a handshake can only time out. */
export async function startSilentServer() {
  const sockets = new Set();
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
  });
  const port = await listening(server);
  return {
    port,
    stop: () => new Promise((resolve) => {
      for (const socket of sockets) socket.destroy();
      server.close(resolve);
    }),
  };
}

/** A loopback port nothing listens on, so a connection is refused. */
export async function closedPort() {
  const server = net.createServer();
  const port = await listening(server);
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * The seam the probe dials through: the staging host stays the server name (so the certificate is checked against
 * it), while the socket goes to the loopback server. `calls` records what the probe asked for.
 */
export function loopbackConnect(port, { ca } = {}) {
  const calls = [];
  const connect = (options) => {
    calls.push({ host: options.host, port: options.port, servername: options.servername });
    return tls.connect({ host: "127.0.0.1", port, servername: options.servername, ...(ca === undefined ? {} : { ca }) });
  };
  connect.calls = calls;
  return connect;
}

/** A seam that must never be used: a test that reaches it has made a probe it should not have. */
export function forbiddenConnect() {
  const calls = [];
  const connect = (options) => {
    calls.push(options);
    throw new Error("The local-certificate probe made a connection it should not have.");
  };
  connect.calls = calls;
  return connect;
}
