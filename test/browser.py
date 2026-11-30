import io
import json
import os
import subprocess
import time
import unittest
import urllib.request
import zipfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

BASE = 'http://127.0.0.1:4173/fieldwalk/'
ASSETS = Path(__file__).resolve().parents[1] / 'public' / 'assets'
MOCK = """(() => {
  const trackers=new Map();let id=0,sequence=0,start;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
    watchPosition(ok,error){trackers.set(++id,{ok,error});start??=Date.now();return id;},
    clearWatch(id){trackers.delete(id);},
    getCurrentPosition(ok){ok({coords:{latitude:35.689,longitude:139.696+sequence*.000025,accuracy:4}});}
  }});
  window.trackers=trackers;
  window.mockFix=()=>{sequence++;for(const {ok} of trackers.values())ok({
    timestamp:start+sequence*1100,coords:{latitude:35.689+sequence*.000025,longitude:139.696+sequence*.000025,accuracy:4}
  });};
  window.mockDeny=()=>{for(const {error} of trackers.values())error({code:1,message:'denied'});};
})()"""


class FieldwalkBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = subprocess.Popen(
            ['npm', 'exec', '--', 'vite', 'preview', '--host', '127.0.0.1', '--port', '4173', '--strictPort'],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True
        )
        for _ in range(50):
            try:
                urllib.request.urlopen(BASE, timeout=1).close()
                break
            except OSError:
                time.sleep(.12)
        else:
            raise RuntimeError('Preview server unavailable')
        cls.playwright = sync_playwright().start()
        cls.browser = cls.playwright.chromium.launch(
            executable_path=os.environ.get('CHROMIUM_PATH'),
            args=['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        )

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.playwright.stop()
        import signal
        os.killpg(cls.server.pid, signal.SIGTERM)
        cls.server.wait(timeout=5)

    def setUp(self):
        self.context = self.browser.new_context(accept_downloads=True)
        self.context.route('https://tile.openstreetmap.org/**', lambda r: r.abort())
        self.page = self.context.new_page()
        self.errors = []
        self.page.on('pageerror', lambda error: self.errors.append(str(error)))
        self.page.on('dialog', lambda dialog: dialog.accept())
        self.page.add_init_script(MOCK)

    def tearDown(self):
        self.context.close()
        self.assertEqual(self.errors, [])

    def open(self):
        self.page.goto(BASE)
        expect(self.page.locator('h1')).to_have_text('街歩き記録')

    def start(self):
        self.open()
        self.page.locator('#sessionName').fill('Interview walk')
        self.page.locator('#participant').fill('P01')
        self.page.locator('#project').fill('Street research')
        self.page.locator('#start').click()
        expect(self.page.locator('#state')).to_have_text('● 記録中')

    def tab(self, name):
        self.page.locator('[data-tab='+name+']').click()

    def add_post(self, kind, title, filename=None):
        self.page.locator('[data-capture='+kind+']').click()
        if filename:
            self.page.locator('#pick-file').set_input_files(ASSETS / filename)
        self.page.locator('#post-title').fill(title)
        self.page.locator('#comment').fill('Field observation')
        self.page.locator('#post-save').click()
        expect(self.page.locator('dialog')).not_to_be_visible()

    def test_gps_pause_navigation_storage_and_restore(self):
        self.start()
        self.page.evaluate('mockFix();mockFix();mockFix()')
        expect(self.page.locator('#metric-distance')).not_to_have_text('0 m')
        self.tab('map')
        self.assertEqual(self.page.evaluate('trackers.size'), 1)
        self.tab('record')
        self.page.locator('#pause').click()
        expect(self.page.locator('#state')).to_have_text('一時停止中')
        self.assertEqual(self.page.evaluate('trackers.size'), 0)
        self.page.reload()
        expect(self.page.locator('#state')).to_have_text('一時停止中')
        self.page.locator('#pause').click()
        expect(self.page.locator('#state')).to_have_text('● 記録中')
        self.page.locator('#finish').click()
        expect(self.page.locator('[data-open]').first).to_be_visible()
        expect(self.page.get_by_text('Interview walk', exact=True).first).to_be_visible()
        self.assertEqual(self.page.evaluate('trackers.size'), 0)

    def test_media_pins_and_manual_position(self):
        self.start()
        self.page.evaluate('mockFix();mockFix();mockFix()')
        for i, (kind, asset) in enumerate([
            ('photo','demo-photo-0.jpg'),('video','demo-video-0.mp4'),
            ('audio','demo-audio-0.wav'),('note',None)
        ]):
            self.add_post(kind, 'Observation '+str(i), asset)
        expect(self.page.locator('#metric-posts')).to_have_text('4')
        self.page.locator('#finish').click()
        expect(self.page.locator('[data-open]').first).to_be_visible()
        self.tab('map')
        expect(self.page.locator('#map [data-pin]').first).to_be_visible()
        expect(self.page.locator('#map line').first).to_be_visible()
        self.page.get_by_text('Observation 3', exact=False).first.click()
        expect(self.page.locator('dialog')).to_be_visible()
        self.page.get_by_role('button', name='地図で位置指定').click()
        self.page.locator('#map').click(position={'x':120,'y':100})
        self.page.get_by_text('Observation 3', exact=False).first.click()
        expect(self.page.locator('dialog')).to_contain_text('manual')

    def test_live_camera_and_microphone_with_chromium_fake_devices(self):
        self.start()
        self.page.evaluate('mockFix();mockFix()')
        self.page.locator('[data-capture=photo]').click()
        self.page.locator('#capture-live').click()
        self.page.wait_for_function("document.querySelector('#live').videoWidth>0")
        self.page.locator('#take').click()
        expect(self.page.locator('#preview img')).to_be_visible()
        self.page.locator('#post-save').click()
        expect(self.page.locator('#metric-posts')).to_have_text('1')
        self.page.locator('[data-capture=video]').click()
        self.page.locator('#capture-live').click()
        self.page.wait_for_function("document.querySelector('#live').videoWidth>0")
        self.page.locator('#take').click()
        expect(self.page.locator('#capture-status')).to_contain_text('記録時間')
        self.page.locator('#stop-media').click()
        expect(self.page.locator('#preview video')).to_be_visible()
        self.page.locator('#post-save').click()
        expect(self.page.locator('#metric-posts')).to_have_text('2')
        self.page.locator('[data-capture=audio]').click()
        self.page.locator('#capture-live').click()
        expect(self.page.locator('#capture-status')).to_contain_text('記録時間')
        self.page.locator('#hold-media').click()
        expect(self.page.locator('#hold-media')).to_have_text('再開')
        self.page.locator('#hold-media').click()
        expect(self.page.locator('#hold-media')).to_have_text('一時停止')
        self.page.locator('#stop-media').click()
        expect(self.page.locator('#preview audio')).to_be_visible()
        self.page.locator('#post-save').click()
        expect(self.page.locator('#metric-posts')).to_have_text('3')
        self.page.locator('#finish').click()
        expect(self.page.locator('[data-open]').first).to_be_visible()

    def test_permission_denied_and_offline_recording(self):
        self.start()
        self.page.evaluate('mockDeny()')
        expect(self.page.locator('#gpsState')).to_have_text('許可なし')
        expect(self.page.locator('#metric-steps')).to_have_text('計測不可')
        self.page.evaluate('navigator.serviceWorker.ready')
        self.page.wait_for_function('navigator.serviceWorker.controller !== null')
        self.context.set_offline(True)
        expect(self.page.locator('#connection')).to_have_text('オフライン')
        self.add_post('note','Offline observation')
        self.page.locator('#finish').click()
        expect(self.page.locator('[data-open]').first).to_be_visible()
        self.page.reload(wait_until='domcontentloaded')
        expect(self.page.get_by_text('Interview walk',exact=True)).to_be_visible()
        self.tab('map')
        self.page.get_by_text('Offline observation',exact=False).first.click()
        expect(self.page.locator('dialog')).to_contain_text('unavailable')

    def test_demo_participants_timeline_replay_and_exports(self):
        self.open()
        self.page.locator('#demo').click()
        expect(self.page.locator('#state')).to_have_text('デモセッション')
        expect(self.page.locator('#map [data-pin]').first).to_be_visible()
        count=self.page.locator('#postList button').count()
        self.page.locator('[data-person="B02"]').uncheck()
        self.assertLess(self.page.locator('#postList button').count(),count)
        self.tab('analysis')
        self.page.locator('[data-event]').filter(has_text='公園入口').click()
        expect(self.page.locator('dialog img')).to_be_visible()
        self.page.get_by_role('button',name='閉じる').click()
        expect(self.page.locator('#readout')).to_contain_text('00:02:50')
        self.page.locator('#rate').select_option('10')
        self.page.locator('#play').click()
        self.page.wait_for_function("Number(document.querySelector('#seek').value)>171")
        self.page.locator('#hold').click()
        self.page.locator('#stop').click()
        expect(self.page.locator('#seek')).to_have_value('0')
        for fmt in ['csv','json','gpx','kml','geojson','zip']:
            with self.page.expect_download() as info:
                self.page.locator('[data-format='+fmt+']').click()
            download=info.value
            payload=Path(download.path()).read_bytes()
            self.assertGreater(len(payload),100,fmt)
            if fmt=='zip':
                with zipfile.ZipFile(io.BytesIO(payload)) as archive:
                    self.assertIn('gps_raw.csv',archive.namelist())
                    self.assertTrue(any(p.startswith('photos/') for p in archive.namelist()))
            if fmt=='json':
                self.assertTrue(json.loads(payload)['demo'])
        with self.page.expect_download():
            self.page.locator('[data-png="0"]').click()

    def test_zip_reimport_and_cloud_local_fallback(self):
        self.start()
        self.add_post('note','Imported observation')
        self.page.locator('#finish').click()
        expect(self.page.locator('[data-open]').first).to_be_visible()
        self.page.locator('[data-open]').first.click()
        with self.page.expect_download() as info:
            self.page.locator('[data-format=zip]').click()
        payload=Path(info.value.path()).read_bytes()
        self.tab('record')
        self.page.locator('#import').set_input_files({'name':'session.zip','mimeType':'application/zip','buffer':payload})
        expect(self.page.locator('[data-open]')).to_have_count(2)
        self.tab('settings')
        expect(self.page.locator('#driveStatus')).to_contain_text('LOCAL')
        self.page.locator('#driveLogin').click()
        expect(self.page.locator('#notice')).to_contain_text('OAuth Client ID')

    def test_viewports_and_language(self):
        self.open()
        for w,h in [(1440,900),(390,844),(360,800),(844,390),(768,1024)]:
            with self.subTest(width=w,height=h):
                self.page.set_viewport_size({'width':w,'height':h})
                for tab in ['map','analysis','settings','record']:
                    self.tab(tab)
                    expect(self.page.locator('[data-tab='+tab+']')).to_be_visible()
                    self.assertTrue(self.page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
        self.page.locator('#language').click()
        expect(self.page.locator('h1')).to_have_text('Field recording')
        self.page.reload()
        expect(self.page.locator('h1')).to_have_text('Field recording')


if __name__ == '__main__':
    unittest.main(verbosity=2)
