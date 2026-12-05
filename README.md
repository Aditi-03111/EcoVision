# EcoVision

**EcoVision** is a wildlife monitoring and anti-poaching prototype. Upload camera-trap media or pair a phone camera with the laptop dashboard for live video and labeled detections. The detection pipeline uses OpenCV CLAHE, YOLOv8, and ResNet-50 animal re-identification with a heuristic fallback. Reviewers can triage high-threat events, inspect sightings on a Leaflet map, and export reviewed data for evaluation and training.

---

## Architecture

```mermaid
flowchart TD
    Phone["Phone browser\n(Rear camera and interval scans)"]
    UI["React + Vite Dashboard\n(Events, Live Scanner, Triage, Map, Profiles, Evaluation)"]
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
    Phone -->|Sampled JPEG frames| API
    Phone <-->|WebRTC video and detection overlays| UI
    API -.->|SSE pairing signals and event updates| UI
    API -.->|SSE pairing signals| Phone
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
│   │   ├── liveScanner.js            # SSE event updates, WebRTC signaling, and scan cooldown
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
│   │   ├── LiveScanner.jsx           # Phone pairing, video preview, and labeled boxes
│   │   ├── Sidebar.jsx               # Workspace navigation and observation upload dialog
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
- **Node.js** `20.19+` or `22.12+` and `npm`
- **Python** `>= 3.10` with `opencv-python`, `numpy`, `ultralytics`, `torch`, `torchvision`, `pillow`

### 2. Install Dependencies

```bash
npm ci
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

#### Try the Live Scanner

1. Connect the phone and laptop to the same Wi-Fi. Open the laptop's **HTTPS network address**, select **Open Dashboard → Live Scanner**, then click **Start Live View**.
2. Open the full **Phone link** in your phone's browser. Check that the pairing codes match, select **Start camera**, and allow camera access. No phone app is required.
3. The laptop displays the camera feed with species labels and confidence scores. Saved observations update the Events Feed, Triage Queue, and Hot-Spot Map automatically. Use **Capture or upload** on the phone to set the camera location or GPS.

The scanner samples frames at intervals and saves an event when it detects animals, people, or vehicles. A 30-second cooldown suppresses repeated sets of labels from the same session and location. If the laptop says **Waiting for phone**, leave that tab open and open the link from that tab on the phone.

The phone camera needs a trusted HTTPS address. For a local demo, use [mkcert](https://github.com/FiloSottile/mkcert#mobile-devices) to create a certificate for the laptop's Wi-Fi IP. Trust the public CA certificate on your test phone and keep the private keys on the laptop. Start EcoVision with the host certificate and key:

```bash
ECOVISION_TLS_CERT=/path/to/cert.pem ECOVISION_TLS_KEY=/path/to/key.pem npm run dev
```

Use Vite's displayed **Network** address, usually `https://<laptop-wi-fi-ip>:5173`. For one-off capture over plain LAN HTTP, open **New observation → Take photo → Analyze image** in the phone's browser.

The repository includes baseline YOLOv8n weights. For live tiger and other wildlife-specific labels, add your trained `yolov8_wildlife.pt` to `backend/ml/weights/`, or point `ECOVISION_YOLO_WEIGHTS` to your checkpoint. The live scanner requires real detector output. The upload workflow may show demo or fallback results, which are labeled on the event card.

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
| `ECOVISION_TLS_CERT`, `ECOVISION_TLS_KEY` | Vite certificate and private key paths for trusted local HTTPS | Unset (HTTP) |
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
Colab notebook [EcoVision_YOLOv8_Wildlife_Training.ipynb](ml/training/EcoVision_YOLOv8_Wildlife_Training.ipynb)

### Wildlife ReID Training (`ml/reid/`)
ResNet-50 backbone with 512-dim L2-normalized embeddings trained via Batch-Hard Triplet or Siamese cosine loss.

```bash
# 1. Train on ATRW-format data (or use --create-demo for smoke tests)
python3 ml/reid/train_reid.py --create-demo --loss triplet --epochs 25

# 2. Evaluate Rank-1, Rank-5, and mAP
python3 ml/reid/evaluate_reid.py --create-demo --weights backend/ml/weights/reid_resnet50.pt
```
Colab notebook [EcoVision_ReID_Training.ipynb](ml/reid/EcoVision_ReID_Training.ipynb)

### Evaluation Report Notebook (`ml/evaluation/`)
- [EcoVision_Evaluation_Report.ipynb](ml/evaluation/EcoVision_Evaluation_Report.ipynb) inspects confusion matrices, per-class AP, and false positives per camera.

---

## Dashboard Views

Select **Open Dashboard** to access the six views. **New observation** opens the photo/video upload form, demo clips, and camera metadata fields.

| View | Description |
| :--- | :--- |
| **Events Feed** | Search by species, camera, or ID. Filter by threat or review status and expand **Output details** for detector, inference time, preprocessing, GPS, and re-identification data. |
| **Live Scanner** | Pair a phone, monitor connection status, and watch the video with detection boxes on the laptop. |
| **Triage Queue** | Review incidents sorted by threat and recency. Acknowledge, dispatch, or resolve incidents and inspect alert logs. |
| **Hot-Spot Map** | View sightings and incident overlays with high-threat and time-of-day filters. |
| **Animal Profiles** | Review candidates, confirm identities, and merge or split profiles. |
| **Evaluation** | Review per-class AP, confusion matrices, ReID metrics, and camera false positives. Export reviewed observations as the Gold Dataset. |

The project manuscript and architecture figure are available in [output/](output/).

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
| `GET` | `/api/events/stream` | SSE stream. New saved observations emit an `event-change` message containing the event ID. |
| `GET` | `/api/events/:id` | Retrieve a single event by ID. |
| `POST` | `/api/upload` | `multipart/form-data` (`image` file up to 100 MB, optional `location`, `timestamp`, `cameraType`, `threshold`, `lat`, `lng`). Runs CLAHE → YOLOv8 → ReID → threat classification → auto High Threat alerts. |
| `PATCH` | `/api/events/:id/review` | Update review status (`{ reviewStatus: "pending" \| "reviewed" \| "confirmed" \| "rejected" }`). |
| `DELETE` | `/api/events/:id` | Delete an event by ID. |

### Live Scanner

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/scanner/:room/signals?role=camera\|viewer` | Subscribe to WebRTC pairing signals. Each room allows one camera and one viewer. |
| `POST` | `/api/scanner/:room/signals` | Relay a `ready`, `watch`, `offer`, or `answer` message. Offers and answers include SDP. |
| `POST` | `/api/scanner/:room/frame` | Scan a JPEG up to 1 MB using multipart field `image`. Returns detections and the saved event ID, or a null ID when no event was saved. |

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
