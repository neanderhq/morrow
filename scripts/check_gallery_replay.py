"""Verify the manifest order and two independently captured PNG sets."""
import hashlib
import re
import struct
import sys
from pathlib import Path

import yaml


def check_gallery(directory):
    manifest = yaml.safe_load(Path('.neander/template.yaml').read_text())
    paths = [manifest['thumbnail'], *manifest['screenshots']]
    if paths[0] != '.neander/screenshots/cover.png' or any(
        not re.fullmatch(r'\.neander/screenshots/[A-Za-z0-9_-]+\.png', name) for name in paths
    ):
        raise ValueError('Expected the cover and ordered PNGs directly under .neander/screenshots')
    names = [Path(path).name for path in paths]
    if len(set(names)) != len(names):
        raise ValueError('The gallery manifest contains duplicate paths')

    previous = None
    for capture in ('first', 'second'):
        folder = directory / capture
        log = (directory / (capture + '.log')).read_text().splitlines()
        reported = [line.removeprefix('Captured ') for line in log if line.startswith('Captured ')]
        if reported != names or {file.name for file in folder.iterdir()} != set(names):
            raise ValueError(f'{capture} capture does not match the manifest files and order')

        hashes = {}
        for name in names:
            png = (folder / name).read_bytes()
            if png[:16] != b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR' or len(png) < 24:
                raise ValueError(f'{capture} {name} is not a PNG')
            if struct.unpack('>II', png[16:24]) != (1500, 1000):
                raise ValueError(f'{capture} {name} must be 1500 × 1000')
            hashes[name] = hashlib.sha256(png).digest()
            if previous is not None and hashes[name] != previous[name]:
                raise ValueError(f'{name} differs between captures')
        if len(set(hashes.values())) != len(names):
            raise ValueError(f'{capture} contains duplicate PNGs')
        previous = hashes

    print(f'Gallery passed: {len(names)} distinct 1500 × 1000 PNGs match byte for byte in manifest order.')


if __name__ == '__main__':
    check_gallery(Path(sys.argv[1]))
