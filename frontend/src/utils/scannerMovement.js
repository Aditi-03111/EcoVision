export function addScannerMovement(detections, previousDetections) {
  return detections.map((detection) => {
    if (detection.label !== 'animal' || !detection.species || !detection.bbox) return detection;

    const sameSpecies = ({ label, species }) => label === 'animal' && species === detection.species;
    const previous = previousDetections.filter(sameSpecies);
    if (previous.length !== 1 || detections.filter(sameSpecies).length !== 1) return detection;

    const before = previous[0].bbox;
    const after = detection.bbox;
    if (!before) return detection;
    const overlaps = Math.min(before.x + before.width, after.x + after.width) > Math.max(before.x, after.x) &&
      Math.min(before.y + before.height, after.y + after.height) > Math.max(before.y, after.y);
    const shift = Math.hypot(
      after.x + after.width / 2 - (before.x + before.width / 2),
      after.y + after.height / 2 - (before.y + before.height / 2)
    );
    const movementThreshold = Math.max(3, 0.2 * Math.min(before.width, before.height, after.width, after.height));
    return overlaps && shift >= movementThreshold ? { ...detection, shiftedInFrame: true } : detection;
  });
}
