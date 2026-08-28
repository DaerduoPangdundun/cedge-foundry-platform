from __future__ import annotations

import math
import unittest
from types import SimpleNamespace

from cad.semantics.cad_dimension_scale_evidence import (
    dimension_measurement,
    dimension_text_override_samples,
)
from cad.semantics.cad_scale_inference import (
    SCALE_INFERENCE_METHOD_VERSION,
    infer_dimension_text_ratio,
    resolve_unit_scale,
)


def linear_dimension(measurement: float, text: str) -> SimpleNamespace:
    return SimpleNamespace(
        dxftype=lambda: "DIMENSION",
        dxf=SimpleNamespace(text=text),
        get_measurement=lambda: measurement,
    )


class DimensionTextOverrideSamplesTest(unittest.TestCase):
    def test_collects_positive_ratios_from_literal_overrides(self) -> None:
        entities = [
            linear_dimension(10.0, "10000"),
            linear_dimension(25.0, "25000"),
            linear_dimension(6.0, "6000"),
            linear_dimension(4.0, "<>"),
            linear_dimension(3.0, ""),
            linear_dimension(2.0, "not numeric"),
            linear_dimension(5.0, "-500"),
        ]
        samples = dimension_text_override_samples(entities)
        self.assertEqual(samples, [1000.0, 1000.0, 1000.0])

    def test_ignores_non_dimension_entities_and_failures(self) -> None:
        def broken() -> float:
            raise RuntimeError("no measurement")

        entities = [
            SimpleNamespace(dxftype=lambda: "LINE"),
            SimpleNamespace(
                dxftype=lambda: "DIMENSION",
                dxf=SimpleNamespace(text="9999"),
                get_measurement=broken,
            ),
        ]
        self.assertEqual(dimension_text_override_samples(entities), [])

    def test_rejects_extreme_or_nonpositive_ratios(self) -> None:
        entities = [
            linear_dimension(1e-9, "10"),
            linear_dimension(10.0, "1e12"),
            linear_dimension(-2.0, "50"),
            linear_dimension(0.0, "50"),
        ]
        self.assertEqual(dimension_text_override_samples(entities), [])

    def test_dimension_measurement_handles_failures(self) -> None:
        self.assertEqual(dimension_measurement(linear_dimension(3.25, "x")), 3.25)
        self.assertIsNone(dimension_measurement(SimpleNamespace(get_measurement=lambda: "bad")))

class InferDimensionTextRatioTest(unittest.TestCase):
    def test_requires_minimum_sample_count(self) -> None:
        self.assertEqual(infer_dimension_text_ratio([1000.0, 1000.0]), (None, 2))

    def test_accepts_tightly_clustered_samples(self) -> None:
        ratio, count = infer_dimension_text_ratio([1000.0, 1001.0, 999.0])
        self.assertAlmostEqual(ratio, 1000.0)
        self.assertEqual(count, 3)

    def test_rejects_scattered_samples(self) -> None:
        ratio, count = infer_dimension_text_ratio([10.0, 1000.0, 100000.0])
        self.assertIsNone(ratio)
        self.assertEqual(count, 3)

    def test_handles_even_sample_counts(self) -> None:
        ratio, count = infer_dimension_text_ratio([998.0, 1000.0, 1002.0, 1004.0])
        self.assertAlmostEqual(ratio, 1001.0)
        self.assertEqual(count, 4)

    def test_filters_nonpositive_values(self) -> None:
        ratio, count = infer_dimension_text_ratio([-1.0, 0.0, 1000.0, 1000.0, 1000.0])
        self.assertAlmostEqual(ratio, 1000.0)
        self.assertEqual(count, 3)


class ResolveUnitScaleTest(unittest.TestCase):
    def test_insunits_takes_priority_over_inference(self) -> None:
        resolution = resolve_unit_scale(4, 1000.0, 5)
        self.assertEqual(resolution["scaleToMeters"], 0.001)
        self.assertEqual(resolution["unitSource"], "insunits")
        self.assertEqual(resolution["scaleInferenceSampleCount"], 5)
        self.assertEqual(resolution["methodVersion"], SCALE_INFERENCE_METHOD_VERSION)

    def test_unitless_metre_convention(self) -> None:
        resolution = resolve_unit_scale(0, 1000.0, 4)
        self.assertEqual(resolution["scaleToMeters"], 1.0)
        self.assertEqual(resolution["unitSource"], "dimension_text_inference_metres")

    def test_unitless_millimetre_convention(self) -> None:
        resolution = resolve_unit_scale(0, 0.001, 3)
        self.assertEqual(resolution["scaleToMeters"], 0.001)
        self.assertEqual(resolution["unitSource"], "dimension_text_inference_millimetres")

    def test_unknown_when_no_code_and_no_samples(self) -> None:
        resolution = resolve_unit_scale(0, None, 0)
        self.assertIsNone(resolution["scaleToMeters"])
        self.assertEqual(resolution["unitSource"], "unknown")

    def test_unrecognised_ratio_stays_unknown(self) -> None:
        resolution = resolve_unit_scale(0, 42.0, 6)
        self.assertIsNone(resolution["scaleToMeters"])
        self.assertEqual(resolution["unitSource"], "unknown")
        self.assertAlmostEqual(resolution["dimensionTextScaleRatio"], 42.0)


if __name__ == "__main__":
    unittest.main()
