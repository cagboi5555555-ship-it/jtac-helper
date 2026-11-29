// Per-app audio for pilot mode (Windows 10 2004+ process loopback).
//   capture list                    -> JSON array of apps playing sound: [{"pid":1,"exe":"arma3_x64.exe","title":"Arma 3"}]
//   capture <pid> <rate> <channels> -> raw 16-bit PCM of that app (and its child processes) on stdout until stdout closes
// Build: csc /nologo /optimize /platform:x64 /out:capture.exe capture.cs
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class Capture {
  [MTAThread]
  static int Main(string[] args) {
    try {
      if (args.Length == 1 && args[0] == "list") { Console.OutputEncoding = new UTF8Encoding(false); Console.Out.Write(List()); return 0; }
      if (args.Length == 1 && args[0] == "buttons") return Buttons();
      if (args.Length == 3) return Record(uint.Parse(args[0]), int.Parse(args[1]), int.Parse(args[2]));
      Console.Error.WriteLine("usage: capture list | capture <pid> <rate> <channels>");
      return 2;
    } catch (Exception e) { Console.Error.WriteLine(e.Message); return 1; }
  }

  static string Esc(string s) {
    var b = new StringBuilder();
    foreach (char c in s ?? "") { if (c == '"' || c == '\\') b.Append('\\').Append(c); else if (c < ' ') b.Append(' '); else b.Append(c); }
    return b.ToString();
  }

  static string List() {
    var seen = new HashSet<uint>();
    var outp = new List<string>();
    var en = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    IMMDeviceCollection devices;
    en.EnumAudioEndpoints(0 /* render */, 1 /* active */, out devices);
    uint count; devices.GetCount(out count);
    for (uint d = 0; d < count; d++) {
      IMMDevice dev; devices.Item(d, out dev);
      Guid iid = typeof(IAudioSessionManager2).GUID; object o;
      dev.Activate(ref iid, 1 /* CLSCTX_INPROC_SERVER */, IntPtr.Zero, out o);
      var mgr = (IAudioSessionManager2)o;
      IAudioSessionEnumerator sessions; mgr.GetSessionEnumerator(out sessions);
      int n; sessions.GetCount(out n);
      for (int i = 0; i < n; i++) {
        IAudioSessionControl2 s; sessions.GetSession(i, out s);
        uint pid; s.GetProcessId(out pid);
        if (pid == 0 || pid == Process.GetCurrentProcess().Id || !seen.Add(pid)) continue;
        try {
          var p = Process.GetProcessById((int)pid);
          outp.Add(string.Format("{{\"pid\":{0},\"exe\":\"{1}.exe\",\"title\":\"{2}\"}}", pid, Esc(p.ProcessName), Esc(p.MainWindowTitle)));
        } catch (ArgumentException) { }
      }
    }
    return "[" + string.Join(",", outp) + "]";
  }

  // Prints Middle / Mouse4 / Mouse5 on each press. A low-level hook must answer Windows at once or every click on the PC
  // lags, so it lives in this small process (never in Python, where the speech model holds the interpreter) and only
  // queues the write. The game still gets the click. Ends when stdin closes.
  static HookProc hookProc;
  static readonly object outLock = new object();
  static int Buttons() {
    var stdout = Console.Out;
    hookProc = (code, wParam, lParam) => {
      if (code >= 0) {
        int msg = wParam.ToInt32(); string name = null;
        if (msg == 0x0207) name = "Middle";
        else if (msg == 0x020B) { int x = Marshal.ReadInt32(lParam, 8) >> 16; name = x == 1 ? "Mouse4" : x == 2 ? "Mouse5" : null; }
        if (name != null) ThreadPool.QueueUserWorkItem(_ => { lock (outLock) { try { stdout.WriteLine(name); stdout.Flush(); } catch (IOException) { Environment.Exit(0); } } });
      }
      return CallNextHookEx(IntPtr.Zero, code, wParam, lParam);
    };
    if (SetWindowsHookEx(14 /* WH_MOUSE_LL */, hookProc, GetModuleHandle(null), 0) == IntPtr.Zero) throw new Exception("mouse hook failed");
    new Thread(() => { Console.In.ReadToEnd(); Environment.Exit(0); }) { IsBackground = true }.Start();
    Msg m;
    while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
    return 0;
  }
  delegate IntPtr HookProc(int code, IntPtr wParam, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr hwnd; public uint message; public IntPtr wParam, lParam; public uint time; public int x, y; }
  [DllImport("user32.dll", SetLastError = true)] static extern IntPtr SetWindowsHookEx(int id, HookProc fn, IntPtr mod, uint thread);
  [DllImport("user32.dll")] static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] static extern int GetMessage(out Msg m, IntPtr hwnd, uint min, uint max);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string name);

  static int Record(uint pid, int rate, int channels) {
    var p = new ActivationParams { ActivationType = 1 /* process loopback */, TargetProcessId = pid, ProcessLoopbackMode = 0 /* include tree */ };
    IntPtr pParams = Marshal.AllocHGlobal(Marshal.SizeOf(p));
    Marshal.StructureToPtr(p, pParams, false);
    var pv = new PropVariantBlob { vt = 65 /* VT_BLOB */, cbSize = (uint)Marshal.SizeOf(p), pBlobData = pParams };
    IntPtr pPv = Marshal.AllocHGlobal(Marshal.SizeOf(pv));
    Marshal.StructureToPtr(pv, pPv, false);
    var done = new Handler();
    IActivateAudioInterfaceAsyncOperation op;
    ActivateAudioInterfaceAsync("VAD\\Process_Loopback", typeof(IAudioClient).GUID, pPv, done, out op);
    if (!done.Done.WaitOne(5000)) throw new Exception("activation timed out");
    if (done.Hr != 0) throw new Exception("activation failed 0x" + done.Hr.ToString("X"));
    var client = (IAudioClient)done.Client;
    var fmt = new WaveFormat { wFormatTag = 1, nChannels = (ushort)channels, nSamplesPerSec = (uint)rate, wBitsPerSample = 16,
      nBlockAlign = (ushort)(channels * 2), nAvgBytesPerSec = (uint)(rate * channels * 2), cbSize = 0 };
    // loopback + convert to the asked format
    client.Initialize(0, 0x00020000 | 0x80000000 | 0x08000000, 2000000, 0, ref fmt, IntPtr.Zero);
    Guid capIid = typeof(IAudioCaptureClient).GUID; object capObj;
    client.GetService(ref capIid, out capObj);
    var cap = (IAudioCaptureClient)capObj;
    client.Start();
    var stdout = Console.OpenStandardOutput();
    var buf = new byte[rate * channels * 2];
    while (true) {
      uint packet; cap.GetNextPacketSize(out packet);
      if (packet == 0) { Thread.Sleep(10); continue; }
      IntPtr data; uint frames, flags; ulong pos, qpc;
      cap.GetBuffer(out data, out frames, out flags, out pos, out qpc);
      int bytes = (int)frames * channels * 2;
      if (bytes > buf.Length) buf = new byte[bytes];
      if ((flags & 2) != 0) Array.Clear(buf, 0, bytes); else Marshal.Copy(data, buf, 0, bytes);
      cap.ReleaseBuffer(frames);
      try { stdout.Write(buf, 0, bytes); stdout.Flush(); } catch (IOException) { return 0; }
    }
  }

  [DllImport("Mmdevapi.dll", ExactSpelling = true, PreserveSig = false)]
  static extern void ActivateAudioInterfaceAsync([MarshalAs(UnmanagedType.LPWStr)] string path, [MarshalAs(UnmanagedType.LPStruct)] Guid riid,
    IntPtr activationParams, IActivateAudioInterfaceCompletionHandler handler, out IActivateAudioInterfaceAsyncOperation op);

  [StructLayout(LayoutKind.Sequential)] struct ActivationParams { public int ActivationType; public uint TargetProcessId; public int ProcessLoopbackMode; }
  [StructLayout(LayoutKind.Sequential)] struct PropVariantBlob { public ushort vt; public ushort r1, r2, r3; public uint cbSize; public IntPtr pBlobData; }
  [StructLayout(LayoutKind.Sequential, Pack = 2)] struct WaveFormat { public ushort wFormatTag, nChannels; public uint nSamplesPerSec, nAvgBytesPerSec; public ushort nBlockAlign, wBitsPerSample, cbSize; }

  public class Handler : IActivateAudioInterfaceCompletionHandler, IAgileObject {
    public readonly ManualResetEvent Done = new ManualResetEvent(false);
    public int Hr; public object Client;
    public void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op) {
      try { op.GetActivateResult(out Hr, out Client); } catch (Exception e) { Hr = Marshal.GetHRForException(e); }
      Done.Set();
    }
  }

  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }
  [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { void EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices); }
  [ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceCollection { void GetCount(out uint n); void Item(uint i, out IMMDevice d); }
  [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
  [ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionManager2 { void GetAudioSessionControl(); void GetSimpleAudioVolume(); void GetSessionEnumerator(out IAudioSessionEnumerator e); }
  [ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionEnumerator { void GetCount(out int n); void GetSession(int i, out IAudioSessionControl2 s); }
  [ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioSessionControl2 {
    void GetState(); void GetDisplayName(); void SetDisplayName(); void GetIconPath(); void SetIconPath(); void GetGroupingParam(); void SetGroupingParam();
    void RegisterAudioSessionNotification(); void UnregisterAudioSessionNotification(); void GetSessionIdentifier(); void GetSessionInstanceIdentifier();
    void GetProcessId(out uint pid);
  }
  [ComImport, Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioClient {
    void Initialize(int shareMode, uint flags, long bufferDuration, long periodicity, ref WaveFormat format, IntPtr session);
    void GetBufferSize(); void GetStreamLatency(); void GetCurrentPadding(); void IsFormatSupported(); void GetMixFormat(); void GetDevicePeriod();
    void Start(); void Stop(); void Reset(); void SetEventHandle();
    void GetService(ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
  }
  [ComImport, Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioCaptureClient {
    void GetBuffer(out IntPtr data, out uint frames, out uint flags, out ulong pos, out ulong qpc);
    void ReleaseBuffer(uint frames); void GetNextPacketSize(out uint frames);
  }
  [ComImport, Guid("72A22D78-CDE4-431D-B8CC-843A71199B6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IActivateAudioInterfaceAsyncOperation { void GetActivateResult(out int hr, [MarshalAs(UnmanagedType.IUnknown)] out object iface); }
  [ComImport, Guid("41D949AB-9862-444A-80F6-C261334DA5EB"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IActivateAudioInterfaceCompletionHandler { void ActivateCompleted(IActivateAudioInterfaceAsyncOperation op); }
  [ComImport, Guid("94ea2b94-e9cc-49e0-c0ff-ee64ca8f5b90"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IAgileObject { }
}
