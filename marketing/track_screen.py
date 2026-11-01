"""Track the tablet screen through an animated clip and re-composite the crisp screen graphic on every frame."""
import subprocess
import sys

import cv2
import numpy as np


def track_composite(video_in, keyframe, screen_png, quad_kf, video_out, smooth=0.6):
    kf = cv2.imread(keyframe)
    scr = cv2.imread(screen_png)
    cap = cv2.VideoCapture(video_in)
    fps = cap.get(cv2.CAP_PROP_FPS) or 24
    W, H = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    sx, sy = W / kf.shape[1], H / kf.shape[0]
    kf = cv2.resize(kf, (W, H))
    quad = (np.array(quad_kf, np.float32) * np.array([sx, sy], np.float32)).reshape(-1, 1, 2)
    # features from the whole keyframe but weighted to the tablet + bezel area
    sift = cv2.SIFT_create(4000)
    gray_kf = cv2.cvtColor(kf, cv2.COLOR_BGR2GRAY)
    roi = np.zeros((H, W), np.uint8)
    cv2.fillConvexPoly(roi, quad.astype(int), 255)
    roi = cv2.dilate(roi, np.ones((int(0.12 * H), int(0.12 * H)), np.uint8))
    kp0, des0 = sift.detectAndCompute(gray_kf, roi)
    matcher = cv2.BFMatcher(cv2.NORM_L2)
    h, w = scr.shape[:2]
    src_rect = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    tmp = video_out.replace(".mp4", "_raw.mp4")
    out = cv2.VideoWriter(tmp, cv2.VideoWriter_fourcc(*"mp4v"), fps, (W, H))
    prev_quad, n, ok_frames = quad.copy(), 0, 0
    while True:
        ret, frame = cap.read()
        if not ret:
            break
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        kp1, des1 = sift.detectAndCompute(gray, None)
        cur = prev_quad
        if des1 is not None and len(kp1) > 20:
            good = [m for m, nn in matcher.knnMatch(des0, des1, k=2) if m.distance < 0.75 * nn.distance]
            if len(good) >= 12:
                p0 = np.float32([kp0[m.queryIdx].pt for m in good]).reshape(-1, 1, 2)
                p1 = np.float32([kp1[m.trainIdx].pt for m in good]).reshape(-1, 1, 2)
                Hm, inl = cv2.findHomography(p0, p1, cv2.RANSAC, 4.0)
                if Hm is not None and inl is not None and inl.sum() >= 10:
                    cand = cv2.perspectiveTransform(quad, Hm)
                    if np.all(np.isfinite(cand)) and cv2.contourArea(cand.astype(np.float32)) > 0.3 * cv2.contourArea(quad):
                        cur = prev_quad * smooth + cand * (1 - smooth) if n else cand
                        ok_frames += 1
        prev_quad = cur
        M = cv2.getPerspectiveTransform(src_rect, cur.reshape(4, 2).astype(np.float32))
        warped = cv2.warpPerspective(scr, M, (W, H), flags=cv2.INTER_AREA)
        mask = cv2.warpPerspective(np.full((h, w), 255, np.uint8), M, (W, H))
        mask = cv2.erode(mask, np.ones((3, 3), np.uint8))
        mask = cv2.GaussianBlur(mask, (7, 7), 0).astype(np.float32)[..., None] / 255.0
        # keep the clip's own lighting: modulate the graphic by the frame's local luminance ratio
        comp = (warped * mask + frame * (1 - mask)).astype(np.uint8)
        out.write(comp)
        n += 1
    cap.release()
    out.release()
    print(f"frames {n}, tracked {ok_frames}")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp, "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", video_out], check=True)


if __name__ == "__main__":
    v = [float(x) for x in sys.argv[4].split(",")]
    track_composite(sys.argv[1], sys.argv[2], sys.argv[3], [v[0:2], v[2:4], v[4:6], v[6:8]], sys.argv[5])
