# EcoVision

**EcoVision** is an AI-powered camera-trap wildlife monitoring and anti-poaching platform built with React, Node.js/Express, Python (OpenCV, Ultralytics YOLOv8, PyTorch/Torchvision), and Leaflet. It processes camera-trap photos and videos through OpenCV CLAHE contrast enhancement, configurable YOLOv8 object detection, ResNet-50 animal re-identification (with heuristic fallback), rule-based poaching threat alerting (Telegram + Email), an interactive Leaflet hot-spot heatmap, and a reviewer feedback loop that exports a curated Gold Dataset.

---

## Architecture

```mermaid
flowchart TD
    UI["React + Vite Dashboard\n(Events, Triage Queue, Leaflet Heatmap, ReID Profiles, Evaluation)"]
    API["Express 5 REST API\n(backend/index.js)"]
    Prep["OpenCV CLAHE Preprocessing\n(backend/services/preprocess.js -> pipeline.py)"]
    Det["YOLOv8 Wildlife Detector\n(backend/services/detection.js -> pipeline.py)"]
    ReID["ResNet-50 512-d ReID / Fallback\n(backend/services/reid.js -> pipeline.py)"]
    Threat["Threat Classifier\n(High / Medium / Low)"]
    Store["Persistence Store\n(JSON fallback or MongoDB)"]
    Alerts["High Threat Alert Engine\n(Telegram Bot + SMTP Email + Retry + Mock Mode)"]
    Gold["Gold Dataset Exporter & Evaluation\n(YOLO Labels + ReID Crops + Confusion Matrix)"]
    TrainYOLO["ml/training/\n(Site-Stratified 80/10/10, YOLOv8 Fine-Tuning)"]
    TrainReID["ml/reid/\n(ResNet-50 Triplet/Siamese on ATRW)"]

    UI <-->|REST / JSON + Multipart Upload| API
    API --> Prep --> Det --> ReID --> Threat --> Store
    Threat -->|High Threat| Alerts
    Store --> UI
    Store --> Gold
    Gold -->|Confirmed + Hard Negatives| TrainYOLO
    Gold -->|ReID Crops| TrainReID
    TrainYOLO -->|yolov8_wildlife.pt| Det
    TrainReID -->|reid_resnet50.pt| ReID
```

---

## Directory Structure

```text
├── backend/
│   ├── config/
│   │   ├── alerts.json & alerts.js   # Telegram/SMTP alert config & mock mode
│   │   ├── locations.js              # Reserve sector GPS registry, triage sort, time-of-day buckets
│   │   ├── models.js                 # Configurable YOLO & ReID weights + ReID threshold
│   │   └── thresholds.js             # Multi-tier detection thresholds (Species > Camera > Global)
│   ├── db/store.js                   # JSON file store (default) or MongoDB persistence
│   ├── ml/
│   │   ├── pipeline.py               # OpenCV CLAHE, YOLOv8 image/video inference, ResNet-50 embed
│   │   └── weights/                  # yolov8n.pt (baseline), yolov8_wildlife.pt, reid_resnet50.pt
│   ├── schemas/
│   │   ├── animal.js                 # Animal profile schema (confirmed / candidate / merged)
│   │   └── event.js                  # Event schema (detections, GPS, triageStatus, reviewStatus)
│   ├── services/
│   │   ├── alerting.js               # Retry-backed Telegram & Email alert dispatcher
│   │   ├── detection.js              # Node-to-Python YOLO bridge + geometry normalization
│   │   ├── evaluation.js             # Confusion matrix, per-class AP, camera FP rates
│   │   ├── goldDataset.js            # Exports confirmed/rejected events to YOLO + ReID crops
│   │   ├── preprocess.js             # Node-to-Python OpenCV CLAHE bridge
│   │   └── reid.js                   # 512-d cosine similarity ReID + candidate flow + fallback
│   ├── utils/geometry.js             # [0, 100]% bounding-box normalization & validation
│   └── index.js                      # Express API entry point
├── frontend/src/
│   ├── components/
│   │   ├── AnimalProfilesPanel.jsx   # Candidate confirmation, merge, and split UI
│   │   ├── EvaluationPanel.jsx       # Confusion matrix, AP, camera FP & Gold Dataset export
│   │   ├── EventCard.jsx             # Detection overlays, ReID badge, review & reject controls
│   │   ├── HotspotMapPanel.jsx       # Leaflet hot-spot heatmap with time-of-day filters
│   │   ├── RangerTriageQueue.jsx     # Threat + recency sorted triage queue & alert log
│   │   ├── Sidebar.jsx               # Upload form (media, location, GPS, demo presets)
│   │   └── ...
│   └── App.jsx
├── ml/
│   ├── training/                     # YOLOv8 dataset prep, fine-tuning, eval & Colab notebook
│   ├── reid/                         # ResNet-50 512-d ATRW training, Rank-1/5/mAP eval & notebook
│   └── evaluation/                   # Evaluation & Gold Dataset analysis notebook
├── sample_images/ & sample_videos/   # Demo camera-trap images and video clips
├── test/                             # 64 automated unit & integration tests (node --test)
└── package.json
```

---

## Setup & Running Locally

### 1. Prerequisites
- **Node.js** `>= 20` and `npm`
- **Python** `>= 3.10` with `opencv-python`, `numpy`, `ultralytics`, `torch`, `torchvision`, `pillow`

### 2. Install Dependencies

```bash
npm install
pip install opencv-python numpy ultralytics torch torchvision pillow
```

### 3. Start the Application

Runs both the Express backend (`http://127.0.0.1:4000`) and Vite React frontend (`http://127.0.0.1:5173`):

```bash
npm run dev
```

Or run them separately:
- **Backend API:** `npm run backend` (port `4000`)
- **Frontend Client:** `npm run frontend` (port `5173`)
- **Production Build:** `npm run build`

### 4. Run Automated Tests

```bash
npm test
```

### 5. Optional Configuration (Environment Variables & Files)

| Variable / File | Purpose | Default |
| :--- | :--- | :--- |
| `MONGODB_URI`, `MONGODB_DB` | Use MongoDB instead of JSON store in `data/` | JSON files in `data/` |
| `ECOVISION_YOLO_WEIGHTS` | Override YOLOv8 weights path | Auto (`yolov8_wildlife.pt` → `yolov8n.pt`) |
| `ECOVISION_REID_WEIGHTS` | Override ResNet-50 ReID checkpoint path | `backend/ml/weights/reid_resnet50.pt` |
| `ECOVISION_REID_THRESHOLD` | Cosine similarity match threshold | `0.78` (trained) / `0.88` (heuristic) |
| `ECOVISION_ALERTS_MOCK` | `true` for demo mock alerts, `false` for live | `true` (via `backend/config/alerts.json`) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Live Telegram Bot credentials | Unset (mock mode) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `ALERT_EMAIL_TO` | Live SMTP email alert credentials | Unset (mock mode) |

---

## ML Training & Evaluation Workflows

### Wildlife Detector Fine-Tuning (`ml/training/`)
Classes: `tiger`, `elephant`, `rhino`, `leopard`, `deer`, `human`, `vehicle`.

```bash
# 1. Prepare site-stratified 80/10/10 YOLO dataset (or use --input-dir <labeled_dir>)
python3 ml/training/prepare_dataset.py --create-demo --output-dir ml/training/datasets/wildlife_yolo

# 2. Fine-tune YOLOv8 with mosaic + brightness + IR grayscale augmentations
python3 ml/training/train_yolo.py --data ml/training/datasets/wildlife_yolo/data.yaml --epochs 50

# 3. Evaluate baseline (yolov8n.pt) vs fine-tuned (yolov8_wildlife.pt): Precision, Recall, mAP@50, mAP@50-95
python3 ml/training/evaluate_yolo.py --dataset-dir ml/training/datasets/wildlife_yolo --split test
```
Colab notebook: [EcoVision_YOLOv8_Wildlife_Training.ipynb](file:///Users/aditi/Desktop/mini%20proj/ml/training/EcoVision_YOLOv8_Wildlife_Training.ipynb)

### Wildlife ReID Training (`ml/reid/`)
ResNet-50 backbone with 512-dim L2-normalized embeddings trained via Batch-Hard Triplet or Siamese cosine loss.

```bash
# 1. Train on ATRW-format data (or use --create-demo for smoke tests)
python3 ml/reid/train_reid.py --create-demo --loss triplet --epochs 25

# 2. Evaluate Rank-1, Rank-5, and mAP
python3 ml/reid/evaluate_reid.py --create-demo --weights backend/ml/weights/reid_resnet50.pt
```
Colab notebook: [EcoVision_ReID_Training.ipynb](file:///Users/aditi/Desktop/mini%20proj/ml/reid/EcoVision_ReID_Training.ipynb)

### Evaluation Report Notebook (`ml/evaluation/`)
- [EcoVision_Evaluation_Report.ipynb](file:///Users/aditi/Desktop/mini%20proj/ml/evaluation/EcoVision_Evaluation_Report.ipynb) inspects confusion matrices, per-class AP, and false positives per camera.

---

## Screenshots & Dashboard Views

Launch `npm run dev` and open `http://localhost:5173` → **Open Dashboard** to access all five workspace tabs. Save captured screenshots into `docs/screenshots/` for documentation/presentations:

| View | Description | Suggested Capture Path |
| :--- | :--- | :--- |
| **Events Feed** | Camera-trap detections with `[0,100]%` bounding boxes, CLAHE scores, ReID Virtual IDs, and review controls (`Pending`, `Reviewed`, `Confirmed`, `Rejected (FP)`) | `docs/screenshots/events-feed.png` |
| **Triage Queue** | Incidents prioritized by threat level (`high` → `medium` → `low`) and recency, with `Acknowledge`, `Dispatch Ranger`, `Resolve`, and Telegram/Email dispatch logs | `docs/screenshots/triage-queue.png` |
| **Hot-Spot Map** | Interactive Leaflet map with radial poaching hot-spot heatmap overlay and time-of-day filters (`Dawn`, `Day`, `Dusk`, `Night`) | `docs/screenshots/hotspot-map.png` |
| **Animal Profiles** | Candidate profiles pending review, confirm button, same-species profile merge, and event-level split drawer | `docs/screenshots/animal-profiles.png` |
| **Evaluation** | Baseline vs. fine-tuned metrics, ReID Rank-1/5/mAP, 8×8 confusion matrix, per-class AP, camera FP table, and Gold Dataset export button | `docs/screenshots/evaluation.png` |

---

## API Reference

Base URL: `http://localhost:4000`

### Health & Summary
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service status, `schemaVersion` (`1.0.0`), and active `storeType` (`json` or `mongodb`). |
| `GET` | `/api/summary` | Aggregate counts: `total`, `highThreat`, `mediumThreat`, `pending`, `knownAnimals`. |

### Events & Media Ingestion
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/events` | List events sorted newest-first. Optional query filters: `?status=pending\|reviewed\|confirmed\|rejected`, `?threat=low\|medium\|high`. |
| `GET` | `/api/events/:id` | Retrieve a single event by ID. |
| `POST` | `/api/upload` | `multipart/form-data` (`image` file up to 100 MB, optional `location`, `timestamp`, `cameraType`, `threshold`, `lat`, `lng`). Runs CLAHE → YOLOv8 → ReID → threat classification → auto High Threat alerts. |
| `PATCH` | `/api/events/:id/review` | Update review status (`{ reviewStatus: "pending" \| "reviewed" \| "confirmed" \| "rejected" }`). |
| `DELETE` | `/api/events/:id` | Delete an event by ID. |

### Ranger Triage & Alerting
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/triage` | Events sorted by threat level (`high` > `medium` > `low`), triage state, and recency. Filters: `?threat=...`, `?triageStatus=...`, `?timeOfDay=dawn\|day\|dusk\|night`. |
| `PATCH` | `/api/events/:id/triage` | Update incident triage state (`{ triageStatus: "open" \| "acknowledged" \| "dispatched" \| "resolved", note? }`). |
| `GET` | `/api/config/alerts` | Inspect sanitized Telegram/Email alerting config and `mockMode`. |
| `PATCH` | `/api/config/alerts` | Update alerting settings (`mockMode`, `retry`, `telegram`, `email`) at runtime. |
| `POST` | `/api/config/alerts/reset` | Reset runtime alerting overrides back to `backend/config/alerts.json` / env defaults. |
| `GET` | `/api/alerts/log` | Recent alert dispatch history (`?limit=30`). |
| `POST` | `/api/alerts/test` | Trigger a High Threat test alert (pass optional `{ eventId }` or `{ location, lat, lng }`). |

### Animal Re-Identification Profiles
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/animals` | List animal profiles. Query filters: `?status=confirmed\|candidate\|merged`, `?species=...`, `?includeMerged=true`. |
| `GET` | `/api/animals/:identity` | Fetch profile details and linked detection events. |
| `PATCH` | `/api/animals/:identity` | Confirm a candidate profile (`{ profileStatus: "confirmed" }`) or update `species` / `notes`. |
| `POST` | `/api/animals/merge` | Merge duplicate/candidate profiles (`{ sourceIdentity \| sourceIdentities, targetIdentity, force? }`), averaging embeddings and reassigning events. |
| `POST` | `/api/animals/split` | Split misgrouped events into a new profile (`{ sourceIdentity, eventIds, newIdentity?, species?, notes? }`). |

### Thresholds & Model Weights Configuration
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/config/thresholds` | Active global, camera-type, and species detection confidence thresholds. |
| `PATCH` | `/api/config/thresholds` | Update thresholds dynamically (values in `[0.05, 0.95]`). |
| `POST` | `/api/config/thresholds/reset` | Reset thresholds to defaults. |
| `GET` | `/api/config/model` | Inspect active YOLO & ReID weights paths, availability, and `reidMatchThreshold`. |
| `PATCH` | `/api/config/model` | Switch active `yoloWeightsPath`, `reidWeightsPath`, or `reidMatchThreshold` (`[0.10, 0.99]`). |
| `POST` | `/api/config/model/reset` | Reset runtime model overrides. |

### Evaluation & Gold Dataset Export
| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/evaluation` | Returns detector baseline-vs-trained comparison, ReID metrics, confusion matrix, per-class AP, and false positives per camera. |
| `POST` | `/api/export/gold-dataset` | Exports `confirmed` and `rejected` events to `exports/gold_dataset/` (YOLO `.txt` labels, hard-negative empties, `yolo/data.yaml`, and OpenCV ReID crops). |
| `GET` | `/api/export/gold-dataset` | Returns the latest `gold_manifest.json` or current eligible `confirmed`/`rejected` counts. |
