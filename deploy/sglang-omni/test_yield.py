"""Run against the staged Apache-2.0 Omni tree with the checkpoint FC mask."""
import pytest
from test_fc_duplex import SPECIAL_TOKENS, fc_state, logits_for
from sglang_omni.models.minicpm_o.duplex_sampler import fc_draw_non_spoken


@pytest.mark.parametrize("enabled", [False, True])
@pytest.mark.parametrize("previous", ["tool_call_end", "think_end", "non_spoken_budget_reached"])
def test_yield_only_after_a_complete_tool_wrapper(monkeypatch, enabled, previous):
    fc = SPECIAL_TOKENS.fc
    state = fc_state()
    state.fc_non_spoken_state = "closed"
    state.fc_non_spoken_ids = [getattr(fc, previous)]
    monkeypatch.delenv("FLAGDIVE_FC_YIELD_AFTER_TOOL", raising=False)
    if enabled:
        monkeypatch.setenv("FLAGDIVE_FC_YIELD_AFTER_TOOL", "1")
    logits = logits_for(**{str(fc.tool_call_start): 50.0})
    token = fc_draw_non_spoken(logits, state, SPECIAL_TOKENS, None)
    if enabled and previous == "tool_call_end":
        assert token == fc.non_spoken_eos
        assert state.fc_non_spoken_state == "start"
    else:
        assert token == fc.tool_call_start
        assert state.fc_non_spoken_state == "tool_empty"


def test_yield_does_not_choose_an_action_or_truncate_a_payload(monkeypatch):
    monkeypatch.setenv("FLAGDIVE_FC_YIELD_AFTER_TOOL", "1")
    fc = SPECIAL_TOKENS.fc
    state = fc_state()
    state.fc_non_spoken_state = "start"
    logits = logits_for(**{str(fc.no_action): 50.0})
    assert fc_draw_non_spoken(logits, state, SPECIAL_TOKENS, None) == fc.no_action
    state.fc_non_spoken_state = "tool"
    state.fc_non_spoken_ids = []
    logits = logits_for(**{str(fc.tool_call_end): 50.0})
    assert fc_draw_non_spoken(logits, state, SPECIAL_TOKENS, None) == fc.tool_call_end
    assert state.fc_non_spoken_state == "closed"
