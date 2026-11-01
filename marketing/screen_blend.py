"""Photoreal screen compositing: keep the shot's own glare/shadows, soften to video sharpness, add bezel shadow + grain."""
import cv2
import numpy as np


def blend_screen(frame, warped, mask_u8, rng=None):
    """frame/warped: BGR uint8 same size; mask_u8: 0/255 screen region. Returns composited BGR uint8."""
    rng = rng or np.random.default_rng(7)
    m = mask_u8 > 0
    if not m.any():
        return frame
    f = frame.astype(np.float32)
    g = warped.astype(np.float32)
    # 1) light map from the original screen (glare, shadows, hand occlusion) — low frequency only
    lum = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY).astype(np.float32)
    lum_blur = cv2.GaussianBlur(lum, (0, 0), 25)
    mean = max(lum_blur[m].mean(), 1.0)
    light = np.clip(lum_blur / mean, 0.55, 1.45)[..., None]
    g = g * (0.6 + 0.4 * light)
    # 2) lift blacks a touch (a lit LCD is never pure black) and tint toward the scene's screen colour
    g = g * 1.35 + 22
    scene = f[m].mean(0)
    gm = g[m].mean(0)
    tint = np.clip(scene / np.maximum(gm, 1), 0.85, 1.15) ** 0.35
    g = g * (tint / tint.mean())
    # 3) add back only the real specular highlights (not the old screen content)
    spec = np.clip(cv2.GaussianBlur(lum, (0, 0), 3) - 165, 0, 90)[..., None]
    g = g + spec * 0.6
    # 4) soften to match video resolution + fine grain
    g = cv2.GaussianBlur(g, (0, 0), 0.7)
    g = g + rng.normal(0, 1.6, g.shape).astype(np.float32)
    # 5) inner bezel shadow + feathered edge
    dist = cv2.distanceTransform(mask_u8, cv2.DIST_L2, 5)
    shade = np.clip(dist / 20.0, 0.0, 1.0) * 0.2 + 0.8
    g = g * shade[..., None]
    soft = cv2.erode(mask_u8, np.ones((3, 3), np.uint8))
    soft = cv2.GaussianBlur(soft, (0, 0), 1.6).astype(np.float32)[..., None] / 255.0
    out = g * soft + f * (1 - soft)
    return np.clip(out, 0, 255).astype(np.uint8)
