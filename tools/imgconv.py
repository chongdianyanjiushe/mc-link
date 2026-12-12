"""图片转换小工具：用法 <python> imgconv.py <src> <format> <dest>
format 支持 png / jpg。失败时退出码非 0。
"""
import sys


def main():
    if len(sys.argv) < 4:
        print('usage: imgconv.py <src> <png|jpg> <dest>', file=sys.stderr)
        return 2
    src, fmt, dest = sys.argv[1], sys.argv[2].lower(), sys.argv[3]
    try:
        from PIL import Image
    except Exception as e:  # noqa: BLE001
        print(f'Pillow 不可用: {e}', file=sys.stderr)
        return 3
    im = Image.open(src)
    im.load()
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGBA')
    if fmt == 'jpg':
        im = im.convert('RGB')
        im.save(dest, 'JPEG', quality=88)
    else:
        im.save(dest, 'PNG')
    return 0


if __name__ == '__main__':
    sys.exit(main())
