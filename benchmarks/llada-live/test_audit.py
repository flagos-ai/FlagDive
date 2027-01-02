import unittest
from audit_fc import instrument
from audit_report import classify, report


class AuditTest(unittest.TestCase):
    def test_pin(self):
        with self.assertRaises(ValueError):
            instrument(b'other')

    def test_boundary(self):
        param = '<param name="text">hello</param>'
        for payload, result in [('', 'absent'), (param, 'present'), (param*2, 'duplicate'),
                                ('<x>'+param+'</x>', 'nested'), ('&', 'unreadable')]:
            raw = '<function name="type">'+payload+'</function>'
            self.assertEqual(classify(raw, 0, 'type'), result)

    def test_alias(self):
        from fc_alias import normalize
        schema = {'properties': {'line': {'type': 'integer'}, 'text': {'type': 'string'}},
                  'required': ['line', 'text']}
        tools = [{'function': {'name': 'type', 'parameters': schema}}]
        alias = '<text>a &amp; b</text>'
        arg = '<param name="line">1</param>'
        normal = '<param name="text">a &amp; b</param>'
        wrap = lambda fields: '<function name="type">'+fields+'</function>'
        self.assertEqual(normalize(wrap(arg+alias), tools), wrap(arg+normal))
        for raw in [wrap(alias), wrap(arg+alias+alias),
                    wrap(arg+'<text xmlns:x="u">v</text>'), wrap(arg+normal+alias),
                    wrap(arg+normal), wrap(arg+'<text><i>hi</i></text>'),
                    wrap(arg+'<text> </text>'), wrap(arg+'<text x="1">v</text>'),
                    wrap(arg+alias+'<other>x</other>'), 'say '+wrap(arg+alias),
                    wrap(arg+alias)*2, wrap(arg+alias)[:-1], wrap(arg+alias+'hello')]:
            self.assertEqual(normalize(raw, tools), raw)
        self.assertEqual(normalize(wrap(arg+alias), []), wrap(arg+alias))
        self.assertEqual(normalize(wrap(arg+alias), tools*2), wrap(arg+alias))

    def test_mismatch(self):
        block = dict(session='s', first=0, raw='<function name="type"/>', parsed=[('type', {})])
        call = dict(id='s-fc-call-0', name='type', args={'text': 'unexpected'}, event='tool_call')
        row = next(report([block], [('file', dict(events=[call]))]))
        self.assertEqual((row['identical'], row['parser_text'], row['client_text']), (0, 0, 1))


if __name__ == '__main__':
    unittest.main()
