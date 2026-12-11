"""Refine coarse detector labels with a species classifier on the original crop."""

import os
from functools import lru_cache
from pathlib import Path

import cv2

DEFAULT_WEIGHTS = Path(__file__).with_name("weights") / "efficientnet_b2_rwightman-c35c1473.pth"
COARSE_CLASSES = {"bear", "bird", "cat", "cow", "dog", "elephant", "giraffe", "horse", "sheep", "zebra"}
SPECIES_NAMES = {
    "tiger": "Tiger",
    "leopard": "Leopard",
    "jaguar": "Jaguar",
    "lion": "Lion",
    "cheetah": "Cheetah",
    "snow leopard": "Snow leopard",
    "American black bear": "Black bear",
    "brown bear": "Brown bear",
    "sloth bear": "Sloth bear",
    "ice bear": "Polar bear",
    "giant panda": "Giant panda",
    "lesser panda": "Red panda",
    "leatherback turtle": "Leatherback sea turtle",
    "axolotl": "Axolotl",
    "African elephant": "Elephant",
    "Indian elephant": "Elephant",
    "tusker": "Elephant",
    "zebra": "Zebra",
}


@lru_cache(maxsize=1)
def load_classifier(checkpoint):
    import torch
    from torchvision.models import EfficientNet_B2_Weights, efficientnet_b2

    weights = EfficientNet_B2_Weights.DEFAULT
    model = efficientnet_b2()
    model.load_state_dict(torch.load(checkpoint, map_location="cpu", weights_only=True))
    return model.eval(), weights.transforms(), weights.meta["categories"]


def object_crop(frame, box):
    height, width = frame.shape[:2]
    x1, y1, x2, y2 = box
    pad_x, pad_y = (x2 - x1) * 0.05, (y2 - y1) * 0.05
    crop = frame[max(0, int(y1 - pad_y)):min(height, int(y2 + pad_y) + 1),
                 max(0, int(x1 - pad_x)):min(width, int(x2 + pad_x) + 1)]
    if not crop.size:
        return None
    h, w = crop.shape[:2]
    size = max(h, w)
    dv, dh = size - h, size - w
    squared = cv2.copyMakeBorder(crop, dv // 2, dv - dv // 2, dh // 2, dh - dh // 2, cv2.BORDER_REPLICATE)
    return cv2.cvtColor(squared, cv2.COLOR_BGR2RGB)


def refine_wildlife(frame, detections):
    """Update ambiguous animal labels only when a supported species clearly wins."""
    override = os.environ.get("ECOVISION_SPECIES_WEIGHTS")
    checkpoint = Path(override) if override else DEFAULT_WEIGHTS
    candidates = [item for item in detections if item["rawLabel"] in COARSE_CLASSES]
    if not candidates or (not override and not checkpoint.is_file()):
        return False

    import torch
    from PIL import Image

    pairs = [(item, object_crop(frame, item["pixelBbox"])) for item in candidates]
    usable = [(item, crop) for item, crop in pairs if crop is not None]
    if not usable:
        return False

    classifier, transform, categories = load_classifier(checkpoint)
    batch = torch.stack([transform(Image.fromarray(crop)) for _, crop in usable])
    with torch.inference_mode():
        values, indices = classifier(batch).softmax(dim=1).topk(2, dim=1)

    refined = False
    for (item, _), (first, second), (best, _) in zip(usable, values.tolist(), indices.tolist()):
        species = SPECIES_NAMES.get(categories[best])
        if not species or species == item["species"] or first < 0.50 or first - second < 0.15:
            continue
        item["localizationConfidence"] = item["confidence"]
        item["confidence"] = round(first, 3)
        item["species"] = species
        item["model"] += " + EfficientNet-B2"
        refined = True
    return refined
