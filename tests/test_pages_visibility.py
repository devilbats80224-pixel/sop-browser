import pathlib
import unittest
from scripts.pages_visibility import visible
class ArtifactVisibilityTest(unittest.TestCase):
    def test_use_only_current_attempt_and_exact_receipt(self):
        old={"id":41,"name":"sop-pages-961-1","expired":False,"size_in_bytes":5832}
        current={"id":52,"name":"sop-pages-961-2","expired":False,"size_in_bytes":5832}
        self.assertFalse(visible([old],current["name"],current["id"]))
        self.assertTrue(visible([old,current],current["name"],current["id"]))
        for wrong in [{**current,"id":53},{**current,"expired":True},{**current,"size_in_bytes":0}]:
            with self.assertRaises(ValueError): visible([wrong],current["name"],current["id"])
        with self.assertRaises(ValueError): visible([current,current],current["name"],current["id"])
    def test_gate_sits_between_upload_and_publish(self):
        workflow=pathlib.Path(".github/workflows/verify.yml").read_text()
        self.assertLess(workflow.index("id: pages_visibility"),workflow.index("uses: actions/deploy-pages@v4"))
        self.assertIn("steps.pages_upload.outputs.artifact_id",workflow)
