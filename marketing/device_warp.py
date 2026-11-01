"""Build a screen-with-bezel device image so the composite also covers the tablet's inner bezel edge (hides tracking drift)."""
import cv2
import numpy as np

BORDER = 0.035


def device_image(screen_bgr):
    h, w = screen_bgr.shape[:2]
    bw, bh = int(w * BORDER), int(h * BORDER)
    W, H = w + 2 * bw, h + 2 * bh
    dev = np.zeros((H, W, 3), np.uint8)
    dev[:] = (14, 14, 16)
    dev[bh:bh + h, bw:bw + w] = screen_bgr
    mask = np.zeros((H, W), np.uint8)
    r = int(min(W, H) * 0.035)
    cv2.rectangle(mask, (r, 0), (W - r, H), 255, -1)
    cv2.rectangle(mask, (0, r), (W, H - r), 255, -1)
    for cx, cy in ((r, r), (W - r, r), (r, H - r), (W - r, H - r)):
        cv2.circle(mask, (cx, cy), r, 255, -1)
    inner = np.array([[bw, bh], [bw + w, bh], [bw + w, bh + h], [bw, bh + h]], np.float32)
    return dev, mask, inner


def warp_device(screen_bgr, quad, out_w, out_h):
    dev, dmask, inner = device_image(screen_bgr)
    M = cv2.getPerspectiveTransform(inner, quad.reshape(4, 2).astype(np.float32))
    warped = cv2.warpPerspective(dev, M, (out_w, out_h), flags=cv2.INTER_AREA)
    mask = cv2.warpPerspective(dmask, M, (out_w, out_h))
    return warped, mask
