"""生成 MCLink.App 的应用图标（绿色圆角方块 + 白色 M），输出多尺寸 ICO。
用法：python make-icon.py <输出.ico>
"""
import sys
from PIL import Image, ImageDraw

S = 256
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)

# 圆角绿色底
d.rounded_rectangle([8, 8, S - 8, S - 8], radius=58, fill=(27, 217, 106, 255))
# 顶部高光
d.rounded_rectangle([8, 8, S - 8, 120], radius=58, fill=(61, 236, 139, 255))
d.rectangle([8, 80, S - 8, 120], fill=(61, 236, 139, 255))

# 白色 M
w = 30
d.line([(64, 192), (64, 92)], fill=(255, 255, 255, 255), width=w)
d.line([(64, 92), (128, 150)], fill=(255, 255, 255, 255), width=w)
d.line([(128, 150), (192, 92)], fill=(255, 255, 255, 255), width=w)
d.line([(192, 92), (192, 192)], fill=(255, 255, 255, 255), width=w)
# 圆角端点
r = w // 2
for pt in [(64, 192), (64, 92), (128, 150), (192, 92), (192, 192)]:
    d.ellipse([pt[0] - r, pt[1] - r, pt[0] + r, pt[1] + r], fill=(255, 255, 255, 255))

out = sys.argv[1] if len(sys.argv) > 1 else "app.ico"
img.save(out, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print("ok", out)
