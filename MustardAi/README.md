# LM Studio Chrome Extension

Chat with your LM Studio local models in a black & grey popup with **streaming** responses.

- **API base:** `http://127.0.0.1:1234`
- **Endpoints used:** `GET /v1/models`, `POST /v1/chat/completions` (streaming)

## Setup

1. **LM Studio:** Start the local server in LM Studio (Developer tab or `lms server start`) and load a model.
2. **Chrome:** Open `chrome://extensions`, enable "Developer mode", click "Load unpacked", and select this folder.

## Logo

- **Popup header:** Add a `logo.png` file in this folder (e.g. 64×64 or 128×128). If missing, the header shows "LM Studio" text.
- **Extension icons:** Replace `icons/icon16.png`, `icons/icon32.png`, and `icons/icon48.png` with your own to customize the toolbar icon.

## Usage

1. Click the extension icon.
2. Choose a model from the dropdown (loaded from `/v1/models`).
3. Type a message and press Enter or click Send. Responses stream in real time.
