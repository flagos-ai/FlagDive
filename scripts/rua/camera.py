"""Render E4 snapshots without advancing the physics clock."""
import base64
import io
import json
import sys
from xml.etree import ElementTree as ET

import mujoco
from PIL import Image


def main():
    stream = sys.argv[1:] == ["--stream"]
    scene = json.loads(sys.stdin.readline())
    root = ET.fromstring(scene["xml"])
    camera = scene["camera"]
    width, height = camera["width"], camera["height"]
    ET.SubElement(root.find("worldbody"), "camera", name="overhead",
                  pos=f'0 {camera["centerY"]/1000} 2', xyaxes="1 0 0 0 1 0",
                  orthographic="true", fovy=str(camera["spanY"]/1000))
    model = mujoco.MjModel.from_xml_string(ET.tostring(root, encoding="unicode"))
    model.vis.global_.offwidth = width
    model.vis.global_.offheight = height
    data = mujoco.MjData(model)
    with mujoco.Renderer(model, height, width) as renderer:
        while True:
            data.qpos[:] = scene["qpos"]
            mujoco.mj_forward(model, data)
            renderer.update_scene(data, camera="overhead")
            image = Image.fromarray(renderer.render())
            if not stream:
                image.save(sys.stdout.buffer, "JPEG", quality=95)
                return
            output = io.BytesIO()
            image.save(output, "JPEG", quality=95)
            print(base64.b64encode(output.getvalue()).decode("ascii"), flush=True)
            line = sys.stdin.readline()
            if not line:
                return
            scene = json.loads(line)


if __name__ == "__main__":
    main()
