import io
from pathlib import Path
import tempfile
import unittest
from urllib import error
from unittest.mock import patch

import collect


class CollectorTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        (self.base / 'feed.token').write_text('0' * 64)
        collect.write_json(self.base / 'solana-ids.json', ['solana'])
        self.now = 1796515202

    def tick(self):
        collect.collect(self.base, lambda: self.now)

    @patch('collect.fetch_json')
    def test_upload_retry_reuses_lists_and_does_nothing_after_delivery(self, fetch):
        day = collect.utc(self.now)[:10]
        fetch.side_effect = [[{'id': str(i)} for i in range(100)], [{'id': 'solana'}],
                             collect.RemoteFailure('HTTP 429', 601)]
        self.tick()
        self.assertEqual(fetch.call_count, 3)
        self.now += 600
        self.tick()
        self.assertEqual(fetch.call_count, 3)
        self.now += 2
        fetch.side_effect = [{'ok': True, 'day': day, 'coinCount': 101, 'inserted': False}]
        self.tick()
        self.assertEqual(fetch.call_count, 4)
        self.assertFalse((self.base / 'pending.json').exists())
        self.tick()
        self.assertEqual(fetch.call_count, 4)

    @patch('collect.fetch_json')
    def test_discard_rejected_market_and_refetch_after_backoff(self, fetch):
        fetch.side_effect = [[{'id': 'duplicate'}] * 100, [{'id': 'solana'}],
                             collect.RejectedSnapshot('invalid_market_feed')]
        self.tick()
        self.assertFalse((self.base / 'pending.json').exists())
        self.now += 300
        day = collect.utc(self.now)[:10]
        fetch.side_effect = [[{'id': str(i)} for i in range(100)], [{'id': 'solana'}],
                             {'ok': True, 'day': day, 'coinCount': 101, 'inserted': True}]
        self.tick()
        self.assertEqual(fetch.call_count, 6)
        self.assertEqual(collect.read_json(self.base / 'state.json')['delivered'], day)

    def test_invalid_market_error_from_real_http_handler(self):
        message = error.HTTPError(collect.FEED, 400, 'bad', {}, io.BytesIO(b'{"error":"invalid_market_lists"}'))
        with patch.object(collect.opener, 'open', side_effect=message):
            with self.assertRaises(collect.RejectedSnapshot):
                collect.fetch_json(collect.FEED)


if __name__ == '__main__':
    unittest.main()
