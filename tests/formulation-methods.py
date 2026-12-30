"""Method regressions with hand-calculated examples; these are not research data."""
import argparse
import csv
import importlib.util
import json
from pathlib import Path
import subprocess
import tempfile
import unittest

SCRIPT = Path(__file__).resolve().parents[1] / 'specialists/characterization/skills/material-characterization/scripts/formulation.py'
spec = importlib.util.spec_from_file_location('formulation', SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def options(**kwargs):
    return argparse.Namespace(path='example.csv', release_protocol=None, strain_window=None,
                              viscosity_window_s=30, **kwargs)


def release_rows(volumes=(10, 10), sampled=(2, 2)):
    return [dict(sample_id='S1', group='A', hour=str(i + 1), medium_volume_ml=str(v),
                 sampled_volume_ml=str(s), concentration_ug_ml=str(i + 1))
            for i, (v, s) in enumerate(zip(volumes, sampled))]


class Methods(unittest.TestCase):
    def derive(self, name, rows, **kwargs):
        params = vars(options()); params.update(kwargs)
        metrics = []
        notes = getattr(module, 'derive_' + name)(rows, argparse.Namespace(**params), metrics)
        return metrics, notes

    def test_release_removed_mass_added_once(self):
        rows = release_rows((10, 10, 10), (2, 3, 1))
        metrics, _ = self.derive('release', rows, release_protocol='equal-volume-replacement')
        self.assertEqual([row[3] for row in metrics], [10, 22, 38])

    def test_release_requires_known_protocol(self):
        with self.assertRaisesRegex(ValueError, 'protocol|协议'):
            self.derive('release', release_rows())

    def test_release_without_replacement_uses_remaining_volume(self):
        metrics, _ = self.derive('release', release_rows((10, 8)), release_protocol='no-replacement')
        self.assertEqual(metrics[-1][3], 18)
        with self.assertRaises(ValueError):
            self.derive('release', release_rows(), release_protocol='no-replacement')

    def test_complete_exchange_sums_interval_mass(self):
        metrics, _ = self.derive('release', release_rows(sampled=(10, 10)), release_protocol='full-exchange')
        self.assertEqual(metrics[-1][3], 30)

    def test_complete_exchange_allows_different_fresh_volumes(self):
        metrics, _ = self.derive('release', release_rows((10, 20), (10, 20)), release_protocol='full-exchange')
        self.assertEqual(metrics[-1][3], 50)

    def test_release_payload_consistency(self):
        rows = release_rows()
        rows[0]['payload_ug'] = '100'; rows[1]['payload_ug'] = '200'
        with self.assertRaisesRegex(ValueError, 'payload|载药'):
            self.derive('release', rows, release_protocol='equal-volume-replacement')

    def test_fractional_retention_time_is_preserved(self):
        metrics, _ = self.derive('retention', [dict(sample_id='S1', group='A', week='1.5', w0_g='1', wt_g='.6')])
        self.assertEqual(metrics[0][2], 'retention_percent_week1.5')

    def test_reused_sample_ids_do_not_merge_groups(self):
        rows = [dict(sample_id='S1', group=g, time_s=str(t), viscosity_pa_s=str(v))
                for g, v in [('A', 1), ('B', 10)] for t in [0, 30]]
        metrics, _ = self.derive('rheology', rows)
        self.assertEqual({r[0]: r[3] for r in metrics}, {'A': 1, 'B': 10})
        self.assertEqual({r[2] for r in metrics}, {'viscosity_pa_s_window_mean'})

    def test_photorheology_reports_only_measured_descriptors(self):
        rows = [dict(sample_id='S1', group='A', time_s=str(t), g_prime_pa=str(g), g_double_prime_pa='10')
                for t, g in [(0, 5), (1, 12), (2, 20), (3, 40)]]
        metrics, _ = self.derive('photorheology', rows)
        values = {r[2]: r[3] for r in metrics}
        self.assertEqual(values['g_prime_above_g_double_prime_first_observed_s'], 1)
        self.assertNotIn('gel_point_s', values)
        self.assertNotIn('plateau_g_prime_pa', values)

    def test_compression_requires_explicit_window(self):
        rows = [dict(sample_id='S1', group='A', strain_percent=str(t), stress_kpa=str(10*t)) for t in [0, 10, 20]]
        with self.assertRaisesRegex(ValueError, '窗口|window'):
            self.derive('compression', rows)
        metrics, _ = self.derive('compression', rows, strain_window=(10, 20))
        self.assertAlmostEqual(metrics[0][3], 1000)

    def test_loading_unloading_is_not_silently_sorted(self):
        rows = [dict(sample_id='S1', group='A', strain_percent=str(t), stress_kpa=str(v))
                for t, v in [(0, 0), (10, 100), (20, 200), (10, 50)]]
        with self.assertRaisesRegex(ValueError, '分支|monotonic'):
            self.derive('compression', rows, strain_window=(10, 20))

    def test_nonfinite_input_is_rejected(self):
        with self.assertRaises(ValueError):
            self.derive('swelling', [dict(sample_id='S1', group='A', wet_mass_g='nan', dry_mass_g='1')])

    def test_endpoint_technical_readings_do_not_create_extra_samples(self):
        rows = [dict(sample_id='S1', group='A', wet_mass_g=str(v), dry_mass_g='1') for v in [2, 4]]
        metrics, _ = self.derive('swelling', rows)
        self.assertEqual(len(metrics), 1)
        self.assertEqual(metrics[0][3], 200)

    def test_different_endpoint_conditions_are_not_averaged(self):
        rows = [dict(sample_id='S1', group='A', wet_mass_g=str(v), dry_mass_g='1', hour=str(t), temperature_c=str(c))
                for v, t, c in [(2, 24, 25), (4, 48, 37)]]
        with self.assertRaisesRegex(ValueError, '条件|condition'):
            self.derive('swelling', rows)

    def run_cli(self, directory, *args):
        subprocess.run(['python3', str(SCRIPT), '--set', str(directory), '--out', str(directory/'out'), *args], check=True, capture_output=True, text=True)
        return json.loads((directory/'out/formulation.json').read_text())

    def test_known_mapping_converts_units_without_changing_source(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            source = root/'rheology.csv'
            original = 'sample,arm,t_s,eta_mpa_s\nS1,A,0,1000\nS1,A,30,3000\n'
            source.write_text(original)
            mapping = {'rheology': {'sample_id': {'column':'sample'}, 'group':{'column':'arm'},
                       'time_s':{'column':'t_s'}, 'viscosity_pa_s':{'column':'eta_mpa_s','scale':.001,
                       'source_unit':'mPa.s','target_unit':'Pa.s'}}}
            (root/'mapping.json').write_text(json.dumps(mapping))
            result = self.run_cli(root, '--tables', 'rheology', '--mapping', str(root/'mapping.json'))
            self.assertEqual(source.read_text(), original)
            self.assertEqual(result['metrics'][0]['value'], 2)
            self.assertEqual(result['audit']['missingTables'], [])
            self.assertEqual(result['audit']['tables']['rheology']['mapping']['viscosity_pa_s']['scale'], .001)
            self.assertEqual(result['audit']['metrics']['viscosity_pa_s_window_mean']['recordedSampleCounts'], {'A': 1})
            self.assertEqual(result['metrics'][0]['source']['rows'], [2, 3])

    def test_failed_table_does_not_leave_partial_metrics(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'swelling.csv').write_text('sample_id,group,wet_mass_g,dry_mass_g\nS1,A,2,1\nS2,A,3,0\n')
            result = self.run_cli(root, '--tables', 'swelling')
            self.assertEqual(result['audit']['failedTables'], ['swelling'])
            self.assertEqual(result['metrics'], [])

    def test_precise_retention_times_keep_distinct_identity_and_sources(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'retention.csv').write_text('sample_id,group,week,w0_g,wt_g\nS1,A,1.234567,1,.6\nS1,A,1.234568,1,.5\n')
            result = self.run_cli(root, '--tables', 'retention')
            self.assertEqual(len({r['metric'] for r in result['metrics']}), 2)
            self.assertEqual([r['source']['rows'] for r in result['metrics']], [[2], [3]])

    def test_precise_release_times_keep_distinct_identity_and_sources(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'release.csv').write_text('sample_id,group,hour,medium_volume_ml,sampled_volume_ml,concentration_ug_ml\nS1,A,1.234567,10,1,1\nS1,A,1.234568,10,1,2\n')
            result = self.run_cli(root, '--tables', 'release', '--release-protocol', 'equal-volume-replacement')
            self.assertEqual(len({r['metric'] for r in result['metrics']}), 2)
            self.assertEqual([r['source']['rows'] for r in result['metrics']], [[2], [2, 3]])

    def test_release_percentage_traces_later_declared_payload(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'release.csv').write_text('sample_id,group,hour,medium_volume_ml,sampled_volume_ml,concentration_ug_ml,payload_ug\nS1,A,1,10,1,1,\nS1,A,2,10,1,2,100\n')
            result = self.run_cli(root, '--tables', 'release', '--release-protocol', 'equal-volume-replacement')
            early = next(r for r in result['metrics'] if r['metric'] == 'release_percent_h1')
            self.assertEqual(early['value'], 10)
            self.assertEqual(early['source']['rows'], [2, 3])

    def test_invalid_unit_label_is_rejected_even_without_scaling(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'rheology.csv').write_text('sample_id,group,time_s,eta\nS1,A,0,1000\nS1,A,30,3000\n')
            (root/'mapping.json').write_text(json.dumps({'rheology': {'viscosity_pa_s': {'column': 'eta', 'source_unit': 'mPa.s', 'target_unit': 'mPa.s'}}}))
            run = subprocess.run(['python3', str(SCRIPT), '--set', str(root), '--out', str(root/'out'),
                                  '--tables', 'rheology', '--mapping', str(root/'mapping.json'), '--strict'], capture_output=True)
            self.assertEqual(run.returncode, 1)
            self.assertEqual(json.loads((root/'out/formulation.json').read_text())['metrics'], [])

    def test_existing_task_directory_with_summary_is_usable(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'swelling.csv').write_text('sample_id,group,wet_mass_g,dry_mass_g\nS1,A,2,1\n')
            (root/'out').mkdir()
            (root/'out/summary.md').write_text('Research question and pending analysis')
            result = self.run_cli(root, '--tables', 'swelling', '--strict')
            self.assertEqual(result['metrics'][0]['value'], 100)
            self.assertEqual((root/'out/summary.md').read_text(), 'Research question and pending analysis')

    def test_existing_calculation_artifact_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root/'swelling.csv').write_text('sample_id,group,wet_mass_g,dry_mass_g\nS1,A,2,1\n')
            (root/'out').mkdir(); (root/'out/metrics.csv').write_text('existing result')
            run = subprocess.run(['python3', str(SCRIPT), '--set', str(root), '--out', str(root/'out'), '--tables', 'swelling'], capture_output=True)
            self.assertNotEqual(run.returncode, 0)
            self.assertEqual((root/'out/metrics.csv').read_text(), 'existing result')

    def test_missing_requested_data_fails_strict(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            run = subprocess.run(['python3', str(SCRIPT), '--set', str(root), '--out', str(root/'out'),
                                  '--tables', 'compression', '--strict'], capture_output=True, text=True)
            self.assertEqual(run.returncode, 1)
            result = json.loads((root/'out/formulation.json').read_text())
            self.assertEqual(result['audit']['missingTables'], ['compression'])


if __name__ == '__main__':
    unittest.main()
