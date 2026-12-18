# Where things are in V-Rush

V-Rush is a computer vision workbench that runs in the browser. The left sidebar (or the menu button on a phone) has these pages: Home, Studio, Matcher, Datasets, Annotate, Reference.

## Annotate (image and video labelling)
- Where: click **Annotate** in the sidebar, or open `/annotate`.
- What it does: draw bounding boxes, segmentation masks, captions, and person identities (Re-ID) on an image or on frames sampled from a video.
- How to start: set Sample FPS and Max frames (video only), confirm sampling, then drop an image or video into the upload box.
- Automatic boxes: click **YOLO current frame** (one frame) or **YOLO all frames** (whole video). Pick the target classes (person, car, ...) and the Confidence threshold first.
- Editing: drag on the image to draw a box, click a box to select it, drag its corners to resize. Ctrl+Z undoes.
- Modes: Bounding boxes, Segmentation, Captions & tags, Identities.
- Saving: projects autosave in your browser. Use **Save project** and download the ZIP export (V-Rush JSON, COCO, YOLO labels, data.yaml).

## Studio (image pipelines)
- Where: click **Studio**, or open `/studio`.
- **Local · Classical CV** tab: stack OpenCV operations (blur, edges, morphology, K-Means, Watershed, GrabCut ...) into a pipeline, press **Run pipeline**, compare before/after, see the histogram, and **Export pipeline** as code.
- **Deep · Learning Lab** tab (`/lab`): YOLO26 object detection and MobileSAM segmentation.
- **Manual Brush** draws an outline to cut out part of an image without SAM.
- **Batch runner** processes a small set of images.

## Matcher (feature matching)
- Where: click **Matcher**, or open `/match`.
- Load Image A and Image B, pick a detector (SIFT, ORB, AKAZE, BRISK) and a matcher (Brute Force or FLANN), then **Run matcher**. RANSAC keeps the geometrically consistent matches and estimates a homography.

## Datasets
- Where: click **Datasets**, or open `/datasets`. Search Kaggle datasets and pull images into Studio or Matcher. Needs a signed-in account.

## Reference
- Where: click **Reference**, or open `/reference`. Explains every pipeline operation and its parameters.

## Profile and agents
- Where: the account menu, or `/profile`. Create agent tokens to use V-Rush tools from AI agents through MCP.

## Sign in
- Open `/signin`. Studio, Matcher and Annotate also work locally without an account.
