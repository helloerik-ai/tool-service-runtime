export async function readLimitedJson(response, limit, error) {
    const protocolError = error();
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > limit)
        throw protocolError;
    if (!response.body)
        throw protocolError;
    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done)
                break;
            size += value.byteLength;
            if (size > limit) {
                await reader.cancel();
                throw protocolError;
            }
            chunks.push(value);
        }
    }
    catch (cause) {
        if (cause === protocolError)
            throw cause;
        throw protocolError;
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    }
    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    }
    catch {
        throw protocolError;
    }
}
