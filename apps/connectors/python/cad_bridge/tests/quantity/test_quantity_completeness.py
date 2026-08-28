from __future__ import annotations

import unittest

from cad.quantity.cad_insert_quantity_metrics import InsertExpansionAccumulator
from cad.quantity.cad_quantity_completeness import quantity_incomplete_reasons


class CadQuantityCompletenessTest(unittest.TestCase):
    def test_all_fail_closed_conditions_have_stable_reasons(self) -> None:
        metrics = InsertExpansionAccumulator(
            unmatched_insert_count=1,
            nested_insert_unmatched_reference_count=1,
            nested_insert_cycle_count=1,
            nested_insert_depth_truncated_count=1,
            truncated_definition_instances=1,
            unsupported_anisotropic_length_count=1,
            insert_reference_budget_exhausted=True,
            source_primitive_budget_exhausted=True,
            primitive_budget_exhausted=True,
        )

        self.assertEqual(quantity_incomplete_reasons(metrics.result()), [
            "root_definition_unmatched",
            "nested_definition_unmatched",
            "nested_insert_cycle_detected",
            "nested_insert_depth_truncated",
            "definition_instance_truncated",
            "anisotropic_length_geometry_unsupported",
            "insert_reference_budget_exhausted",
            "source_primitive_budget_exhausted",
            "output_primitive_budget_exhausted",
        ])


if __name__ == "__main__":
    unittest.main()
