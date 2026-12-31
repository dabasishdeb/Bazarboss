export async function createSignedStorageUrl(
  bucket: string,
  objectPath: string,
  expiresInSeconds = 120
): Promise<string> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    throw new Error('Supabase storage credentials missing');
  }
  const res = await fetch(`${supabaseUrl}/storage/v1/object/sign/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ expiresIn: expiresInSeconds }),
  });
  if (!res.ok) {
    throw new Error(`Storage sign failed (${res.status})`);
  }
  const data = (await res.json()) as { signedURL?: string };
  if (!data.signedURL) {
    throw new Error('Storage sign returned no URL');
  }
  return `${supabaseUrl}/storage/v1${data.signedURL}`;
}
