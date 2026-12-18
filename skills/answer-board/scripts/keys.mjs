// Keys and tokens the person saves (Claude, xAI, Notion): kept in the computer's own password store and nowhere else.
// On a Mac that is the Keychain; on Windows, Credential Manager (Control Panel shows them under Windows Credentials as
// "<service>/<account>"). A key is never on a command line, in a file or in the surroundings of a program: it goes in
// and comes out through a pipe.
//   keyStore(service, account, ok)   { read, write, drop }; ok says whether a text looks like this kind of key
//     read()     the key, or '' when there is none or it does not look like one
//     write(k)   true once it is saved and reads back the same
//     drop()     true once it is gone
import { spawnSync } from 'node:child_process';

const SECURITY = process.env.GRIND_SECURITY || '/usr/bin/security';   // the checks use a stand-in, so they never touch the Keychain
const mac = (service, account) => {
  const security = (args, input) => spawnSync(SECURITY, args, { encoding: 'utf8', timeout: 8000, ...(input ? { input } : {}) });
  return {
    get: () => { const r = security(['find-generic-password', '-s', service, '-a', account, '-w']); return r.status === 0 ? r.stdout.trim() : ''; },
    set: (k) => security(['-i'], `add-generic-password -U -s "${service}" -a "${account}" -w "${k}"\n`).status === 0,   // through its own prompt
    del: () => { security(['delete-generic-password', '-s', service, '-a', account]); },
  };
};

// Windows has no program that reads Credential Manager back, so PowerShell, which every PC has, calls Windows itself.
const ASK = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace Grind -Name Store -MemberDefinition @'
[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct CREDENTIAL {
  public uint Flags; public uint Type; public string TargetName; public string Comment; public long LastWritten; public uint BlobSize; public IntPtr Blob;
  public uint Persist; public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName; }
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CredReadW(string target, uint type, uint flags, out IntPtr found);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CredWriteW(ref CREDENTIAL c, uint flags);
[DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)] public static extern bool CredDeleteW(string target, uint type, uint flags);
[DllImport("advapi32.dll")] public static extern void CredFree(IntPtr p);
'@
$name = $env:GRIND_STORE_NAME; $what = $env:GRIND_STORE_DO; $M = [Runtime.InteropServices.Marshal]
if ($what -eq 'get') {
  $p = [IntPtr]::Zero; if (-not [Grind.Store]::CredReadW($name, 1, 0, [ref]$p)) { exit 3 }
  $c = $M::PtrToStructure($p, [type][Grind.Store+CREDENTIAL]); $b = New-Object byte[] $c.BlobSize; $M::Copy($c.Blob, $b, 0, $b.Length); [Grind.Store]::CredFree($p)
  [Console]::Out.Write([Convert]::ToBase64String($b))
} elseif ($what -eq 'set') {
  $b = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()); $c = New-Object Grind.Store+CREDENTIAL
  $c.Type = 1; $c.TargetName = $name; $c.UserName = $env:GRIND_STORE_USER; $c.Persist = 2; $c.BlobSize = $b.Length; $c.Blob = $M::AllocHGlobal($b.Length); $M::Copy($b, 0, $c.Blob, $b.Length)
  $done = [Grind.Store]::CredWriteW([ref]$c, 0); $M::FreeHGlobal($c.Blob); if (-not $done) { exit 4 }
} else { [void][Grind.Store]::CredDeleteW($name, 1, 0) }`;
const windows = (service, account) => {
  const store = (what, input) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(ASK, 'utf16le').toString('base64')],
    { encoding: 'utf8', timeout: 30000, windowsHide: true, input: input || '', env: { ...process.env, GRIND_STORE_DO: what, GRIND_STORE_NAME: `${service}/${account}`, GRIND_STORE_USER: account } });
  return {   // the text is kept as Windows' own programs keep it (UTF-16), so it can be read there too
    get: () => { const r = store('get'); return r.status === 0 ? Buffer.from(r.stdout.trim(), 'base64').toString('utf16le') : ''; },
    set: (k) => store('set', Buffer.from(k, 'utf16le').toString('base64')).status === 0, del: () => { store('del'); },
  };
};

export function keyStore(service, account, ok) {
  const s = (process.platform === 'win32' ? windows : mac)(service, account), read = () => { const k = s.get(); return ok(k) ? k : ''; };
  return { read, write: (k) => ok(k) && s.set(k) && read() === k, drop: () => { s.del(); return !read(); } };
}
