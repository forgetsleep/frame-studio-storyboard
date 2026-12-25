import unittest
from unittest.mock import patch
import render

class Captured(Exception):
    pass

class RoleTests(unittest.TestCase):
    def graph(self, action, role):
        with patch.object(render,'translate',side_effect=lambda text:text), \
             patch.object(render.pose,'apply'), \
             patch.object(render,'request',side_effect=lambda url,body: self.capture(body)):
            with self.assertRaises(Captured) as ctx:
                render.draw(dict(prompt=action,continuity=role),[])
            return ctx.exception.args[0]

    def capture(self, body):
        raise Captured(body['prompt'])

    def test_stable_character(self):
        role='yellow jacket, white hat'
        seeds=set()
        for action in ['俯身打开背包','坐在木长椅上','望向大海','双手举相机拍照']:
            g=self.graph(action,role)
            seeds.add(g['5']['inputs']['seed'])
            text=g['2']['inputs']['text']
            self.assertLess(text.index(role),text.index(action))
            self.assertEqual(text.count(role),1)
        self.assertEqual(len(seeds),1)
        self.assertNotIn(self.graph('坐下','blue jacket')['5']['inputs']['seed'],seeds)

    def test_unprofiled(self):
        self.assertIn('street',self.graph('street','')['2']['inputs']['text'])
