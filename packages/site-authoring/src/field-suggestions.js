function fieldEditDistance(field, candidate) {
  let beforePrevious = [];
  let previous = Array.from({ length: candidate.length + 1 }, (_, index) => index);
  for (let i = 1; i <= field.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= candidate.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + Number(field[i - 1] !== candidate[j - 1]),
      );
      if (i > 1 && j > 1 && field[i - 1] === candidate[j - 2] && field[i - 2] === candidate[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1);
      }
    }
    beforePrevious = previous;
    previous = current;
  }
  return previous[candidate.length];
}

export function closeFieldMatch(key, names) {
  let nearest;
  let bestDistance = key.length < 8 ? 2 : 3;
  for (const name of names) {
    if (Math.abs(key.length - name.length) > bestDistance) continue;
    const distance = fieldEditDistance(key, name);
    if (distance === bestDistance) nearest = undefined;
    if (distance >= bestDistance) continue;
    nearest = name;
    bestDistance = distance;
  }
  return nearest;
}

export function unknownFieldHint(nearest, helpTopic = "theme") {
  return nearest === undefined
    ? ` See 'taproot-site help ${helpTopic}' for the supported fields.`
    : ` Did you mean '${nearest}'?`;
}
