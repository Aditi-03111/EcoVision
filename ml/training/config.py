"""
Shared configuration and class taxonomy for EcoVision YOLOv8 wildlife detector training.
"""

WILDLIFE_CLASSES = [
    "tiger",
    "elephant",
    "rhino",
    "leopard",
    "deer",
    "human",
    "vehicle",
]

CLASS_TO_ID = {name: idx for idx, name in enumerate(WILDLIFE_CLASSES)}
ID_TO_CLASS = {idx: name for idx, name in enumerate(WILDLIFE_CLASSES)}

# Mapping from pretrained COCO class names to EcoVision 7-class taxonomy
COCO_TO_ECOVISION = {
    "person": "human",
    "bicycle": "vehicle",
    "car": "vehicle",
    "motorcycle": "vehicle",
    "bus": "vehicle",
    "truck": "vehicle",
    "boat": "vehicle",
    "cat": "tiger",      # Closest COCO proxy for big cats in baseline comparison
    "elephant": "elephant",
    "cow": "rhino",      # Closest COCO proxy for large ungulates in baseline comparison
    "horse": "deer",
    "sheep": "deer",
}

DEFAULT_SPLIT_RATIOS = {
    "train": 0.80,
    "val": 0.10,
    "test": 0.10,
}

# YOLOv8 fine-tuning augmentation defaults tuned for camera-trap imagery
# (daylight glare, nighttime infrared grayscale, foliage occlusion)
DEFAULT_TRAIN_AUGMENTATIONS = {
    "mosaic": 1.0,       # Combine 4 trap images to handle partial occlusion & scale
    "hsv_h": 0.015,
    "hsv_s": 0.5,
    "hsv_v": 0.45,       # Brightness jitter for twilight / IR flash variations
    "bgr": 0.0,
    "fliplr": 0.5,
    "scale": 0.5,
    "translate": 0.1,
    "degrees": 10.0,
    "mixup": 0.15,
    "grayscale_prob": 0.25,  # Custom offline/pre-epoch IR grayscale simulation
}
