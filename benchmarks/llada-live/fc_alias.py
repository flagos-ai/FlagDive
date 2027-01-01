"""Opt-in normalization of a closed FC payload in an isolated experiment."""


def normalize(block, tools):
    import re
    from xml.etree import ElementTree as ET
    # Do not infer actions or values from prose, nested XML, or incomplete calls.
    if len(block) > 8192 or '<!' in block or '<?' in block:
        return block
    if re.search(r'\sxmlns(?:\s*=|:)', block):
        return block
    try:
        root = ET.fromstring(block)
    except ET.ParseError:
        return block
    if root.tag != 'function' or set(root.attrib) != {'name'} or (root.text or '').strip():
        return block
    specs = [t.get('function', t) for t in tools if isinstance(t, dict)]
    matches = [t for t in specs if isinstance(t, dict) and t.get('name') == root.get('name')]
    if len(matches) != 1:
        return block
    schema = matches[0].get('parameters') or {}
    props, required = schema.get('properties', {}), set(schema.get('required', []))
    seen = set()
    alias = None
    for node in root:
        if len(node) or (node.tail or '').strip() or not (node.text or '').strip():
            return block
        if node.tag == 'param' and set(node.attrib) == {'name'}:
            key = node.get('name')
        elif (alias is None and not node.attrib and node.tag in required and
              node.tag not in {'param', 'function', 'tool_call'} and
              props.get(node.tag, {}).get('type') == 'string'):
            key, alias = node.tag, node
        else:
            return block
        if key in seen or key not in props:
            return block
        seen.add(key)
    if alias is None or not required <= seen:
        return block
    alias.set('name', alias.tag)
    alias.tag = 'param'
    return ET.tostring(root, encoding='unicode')
