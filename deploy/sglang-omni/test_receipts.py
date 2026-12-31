"""Run from a patched upstream checkout with tests/unit_test/minicpm_o on PYTHONPATH."""
from types import SimpleNamespace
from test_fc_duplex import (SESSION, SPECIAL_TOKENS, TimedChunk, adapter_and_request,
                            plan_payload, CONTROL, SESSION_CONTROL)
from test_delegate_calls import voice
from sglang_omni.models.minicpm_o.session_adapters import (
    INJECT_TEXT, OutputConverter, ToolResponse, tool_response_chunk,
)
from sglang_omni.serve.realtime.output import ToolResultReceipt
from sglang_omni.serve.realtime.projection import project_output


def test_batch_ids_follow_the_consuming_unit_once():
    adapter, req, tokenizer = adapter_and_request()
    tokenizer.encode.return_value = [1]
    adapter.control(SESSION, tool_response_chunk([
        ToolResponse(id=i, name="click", response="ok") for i in ("a", "b")
    ], None))
    data = adapter.build(SESSION, TimedChunk("audio", 0, 1000, 0, b""), plan_payload(req))
    assert data.applied_call_ids == ("a", "b")
    data.req = SimpleNamespace(origin_input_ids=[SPECIAL_TOKENS.unit])
    data.output_ids = [SPECIAL_TOKENS.listen]
    data.generated_unit_ids = []
    data.thinker_state.fc_spoken_ids = [SPECIAL_TOKENS.listen]
    payload = adapter.result(SESSION, data)
    assert payload.data["applied_call_ids"] == ("a", "b")
    later = adapter.build(SESSION, TimedChunk("audio", 1000, 1000, 1, b""), plan_payload(req))
    assert later.applied_call_ids == ()


def test_standalone_event_does_not_fake_a_tool_output():
    adapter, req, tokenizer = adapter_and_request()
    tokenizer.encode.return_value = [1]
    adapter.control(SESSION, TimedChunk(CONTROL, 0, 0, 0,
        {"type": INJECT_TEXT, "role": "system", "text": "Observe again."},
        format=SESSION_CONTROL))
    data = adapter.build(SESSION, TimedChunk("audio", 0, 1000, 0, b""), plan_payload(req))
    assert SPECIAL_TOKENS.fc.standalone_event_start in data.perception_token_ids
    assert data.applied_call_ids == ()
    assert not data.thinker_state.injected_token_ids


def test_partial_audio_never_publishes_duplicate_receipts():
    converter = OutputConverter()
    chunk = voice(0)
    chunk.payload.update(applied_call_ids=["a", "b"], is_partial_unit=True)
    assert not converter(chunk)
    chunk.payload.update(is_partial_unit=False)
    events = converter(chunk)
    assert events == [ToolResultReceipt("a", 0), ToolResultReceipt("b", 0)]
    added, done = map(project_output, [ToolResultReceipt("a"), events[0]])
    assert added["type"] == "conversation.item.added"
    assert added["item"]["id"] == done["item"]["id"]
    assert done["type"] == "conversation.item.done"
    assert done["item"]["status"] == "completed"
    assert done["sglang"]["unit_id"] == "unit_0"
