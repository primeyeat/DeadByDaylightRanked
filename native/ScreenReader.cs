using System;
using System.Text;
using System.Diagnostics;
using Windows.Storage.Streams;
using Windows.Foundation;
using System.Linq;
using System.Runtime.InteropServices;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;

// One request per line over private pipes. Only images supplied by the
// tracker are decoded. No text or pixels are written to disk by this helper.
class ScreenReader {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr handle, out uint pid);
    static bool IsGame() {
        uint pid;
        GetWindowThreadProcessId(GetForegroundWindow(), out pid);
        using (var p = Process.GetProcessById((int)pid)) {
            return p.ProcessName.StartsWith("DeadByDaylight", StringComparison.OrdinalIgnoreCase);
        }
    }

    static T Wait<T>(IAsyncOperation<T> operation) {
        while (operation.Status == AsyncStatus.Started) System.Threading.Thread.Sleep(5);
        return operation.GetResults();
    }
    static string Read(OcrEngine engine, string png) {
        if (engine == null) return "ERR No Windows OCR language installed";
        using (var stream = new InMemoryRandomAccessStream()) {
            using (var writer = new DataWriter(stream)) {
                writer.WriteBytes(Convert.FromBase64String(png));
                Wait<uint>(writer.StoreAsync());
                writer.DetachStream();
            }
            stream.Seek(0);
            var decoder = Wait(BitmapDecoder.CreateAsync(stream));
            using (var bitmap = Wait(decoder.GetSoftwareBitmapAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore))) {
                var result = Wait(engine.RecognizeAsync(bitmap));
                return String.Join("\t", result.Lines.Where(l=>l.Words.Count>0).Select(l=>{
                    var box = l.Words[0].BoundingRect;
                    return (int)box.X + "," + (int)box.Y + "," + (int)box.Height + "," + l.Text.Replace('\t',' ');
                }));
            }
        }
    }
    static void Main() {
        Console.OutputEncoding = new UTF8Encoding(false);
        OcrEngine engine = null;
        string line;
        while ((line = Console.ReadLine()) != null) {
            try {
                if (line == "?") Console.WriteLine(IsGame() ? "1" : "0");
                else {
                    if (engine == null) engine = OcrEngine.TryCreateFromUserProfileLanguages();
                    Console.WriteLine(Read(engine, line));
                }
            } catch (Exception ex) { Console.WriteLine("ERR " + ex.Message.Split('\n')[0].Trim()); }
        }
    }
}
