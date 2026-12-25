import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import pose

class PoseTest(unittest.TestCase):
    def test_routes(self):
        for phrase, key in [
            ("侧面站在海边","profile"), ("俯身取出相机","reach"),
            ("举相机到眼前","shoot"), ("坐在木长椅","sit"),
            ("手持照片，双手特写","hands"), ("背对镜头走向远方","walk"),
            ("空镜",""), ("两人坐在长椅",""), ("不要坐下",""), ("猫坐在窗边",""),
        ]:
            self.assertEqual(pose.intent(phrase)[0],key)

    def test_guides(self):
        for rig in pose.RIGS:
            for w,h in [(896,504),(504,896),(640,640)]:
                im=pose.guide(rig,"",w,h)
                self.assertEqual(im.size,(w,h))
                self.assertIsNotNone(im.getbbox())

    def test_optional_control(self):
        with TemporaryDirectory() as directory, patch.object(pose,'MODELS',Path(directory)):
            graph={"5":{"inputs":{"model":["14",0]}}}
            self.assertFalse(pose.apply(graph,"sit","",896,504,None))
            file=Path(directory)/"controlnet"/pose.MODEL
            file.parent.mkdir()
            file.touch()
            self.assertFalse(pose.apply(graph,"hands","",896,504,None))
            self.assertTrue(pose.apply(graph,"sit","",896,504,lambda im:"rig.png"))
            self.assertEqual(graph["5"]["inputs"],dict(model=["14",0],positive=["24",0],negative=["24",1]))
