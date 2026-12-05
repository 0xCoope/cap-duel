const encoder = new TextEncoder();

export async function matchesToken(candidate, expected, purpose) {
  // HMAC verification performs the secret comparison in WebCrypto and works
  // with both workerd and Node's implementation.
  const algorithm = {name:'HMAC',hash:'SHA-256'};
  const [suppliedKey,expectedKey] = await Promise.all([
    crypto.subtle.importKey('raw',encoder.encode(candidate),algorithm,false,['sign']),
    crypto.subtle.importKey('raw',encoder.encode(expected),algorithm,false,['verify'])
  ]);
  const scope = encoder.encode(purpose);
  const signature = await crypto.subtle.sign('HMAC',suppliedKey,scope);
  return crypto.subtle.verify('HMAC',expectedKey,signature,scope);
}

export async function readBody(request, limit) {
  if (Number(request.headers.get('content-length'))>limit) return null;
  const reader=request.body?.getReader();
  if (!reader) return new Uint8Array(0);
  const parts=[];
  let length=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) break;
    length+=value.byteLength;
    if (length>limit) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for (const part of parts) {bytes.set(part,offset);offset+=part.byteLength;}
  return bytes;
}
