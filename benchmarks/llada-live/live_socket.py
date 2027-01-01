"""Private one-lab relay. Never bind host TCP or forward arbitrary destinations."""
import asyncio
import os
from pathlib import Path
import re


async def forward(reader, writer):
    while data := await reader.read(65536):
        writer.write(data)
        await writer.drain()
    if writer.can_write_eof():
        writer.write_eof()


async def handle(reader, writer):
    peer = None
    try:
        source, peer = await asyncio.open_connection("127.0.0.1", 18884)
        async with asyncio.timeout(90):
            async with asyncio.TaskGroup() as tasks:
                tasks.create_task(forward(reader, peer))
                tasks.create_task(forward(source, writer))
    finally:
        writer.close()
        if peer:
            peer.close()


def socket_path():
    name = os.environ['FD_VOICE_LINK']
    if not re.fullmatch('ab-[a-z0-9-]+', name):
        raise ValueError("invalid private lab")
    path = Path('/lab/hfenv') / name
    if path.resolve() != path or path.stat().st_mode & 0o077:
        raise ValueError("unsafe socket directory")
    return str(path / 'live.sock')


async def serve():
    os.umask(0o077)
    path = socket_path()
    if os.path.lexists(path):
        raise FileExistsError(path)
    async with await asyncio.start_unix_server(handle, path) as server:
        await server.serve_forever()


if __name__ == '__main__':
    asyncio.run(serve())
