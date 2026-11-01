"""Composite the exact screen graphic onto the tablet in a keyframe (detect the dark screen quad, perspective-warp the PNG onto it)."""
import os
import sys

import cv2
import numpy as np

from device_warp import warp_device
from screen_blend import blend_screen


def screen_quad(img, roi=None):
    x0, y0, x1, y1 = roi or (0, 0, img.shape[1], img.shape[0])
    sub = img[y0:y1, x0:x1]
    hsv = cv2.cvtColor(sub, cv2.COLOR_BGR2HSV)
    dark = cv2.inRange(hsv, (0, 0, 0), (180, 255, 95))
    chips = cv2.inRange(hsv, (0, 120, 80), (180, 255, 255))
    mask = cv2.bitwise_or(dark, chips)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
    mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, np.ones((41, 41), np.uint8))
    cnts, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    c = max(cnts, key=cv2.contourArea)
    hull = cv2.convexHull(c)
    peri = cv2.arcLength(hull, True)
    approx = None
    for eps in (0.02, 0.03, 0.05, 0.08):
        a = cv2.approxPolyDP(hull, eps * peri, True)
        if len(a) == 4:
            approx = a
            break
    if approx is None:
        approx = cv2.boxPoints(cv2.minAreaRect(hull)).astype(int).reshape(-1, 1, 2)
    pts = approx.reshape(4, 2).astype(np.float32) + np.array([x0, y0], np.float32)
    s, d = pts.sum(1), np.diff(pts, axis=1).ravel()
    return np.array([pts[np.argmin(s)], pts[np.argmin(d)], pts[np.argmax(s)], pts[np.argmax(d)]], np.float32)  # tl, tr, br, bl


def composite(frame_path, screen_path, out_path, inset=0.985, corners=None, roi=None):
    img = cv2.imread(frame_path)
    scr = cv2.imread(screen_path)
    quad = np.array(corners, np.float32) if corners else screen_quad(img, roi)
    dbg = img.copy()
    cv2.polylines(dbg, [quad.astype(int)], True, (0, 255, 255), 3)
    cv2.imwrite(out_path.replace(".jpg", "_debug.jpg"), dbg)
    ctr = quad.mean(0)
    quad = ctr + (quad - ctr) * inset
    warped, mask = warp_device(scr, quad, img.shape[1], img.shape[0])
    out = blend_screen(img, warped, mask, plain_screen=os.environ.get('PLAIN_SCREEN') == '1')
    cv2.imwrite(out_path, out, [cv2.IMWRITE_JPEG_QUALITY, 95])
    print(out_path, quad.astype(int).tolist())


if __name__ == "__main__":
    # usage: composite_screen.py frame screen out [--roi x0,y0,x1,y1 | tlx,tly,trx,try,brx,bry,blx,bly]
    c, roi = None, None
    if len(sys.argv) > 5 and sys.argv[4] == "--roi":
        roi = tuple(int(x) for x in sys.argv[5].split(","))
    elif len(sys.argv) > 4:
        v = [float(x) for x in sys.argv[4].split(",")]
        c = [v[0:2], v[2:4], v[4:6], v[6:8]]
    composite(*sys.argv[1:4], corners=c, roi=roi)
