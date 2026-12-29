"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFile, spawn } = require("child_process");

const AUDIO_BAND_COUNT = 32;
const DEFAULT_STOP_GRACE_MS = 1500;

/**
 * Pure C# 5.0 (.NET Framework 4.x csc.exe) Windows Core Audio WASAPI Loopback FFT Engine.
 * - Zero external dependencies; compiles once into %TEMP%\spotify_we_cache\we_audio_fft.exe.
 * - Uses IMMDeviceEnumerator / IMMDevice / IAudioClient (AUDCLNT_STREAMFLAGS_LOOPBACK) / IAudioCaptureClient.
 * - Properly frees CoTaskMem allocations & COM RCWs in finally blocks (no COM leaks).
 * - Automatically reconnects when default audio endpoint changes or device is invalidated.
 * - Performs Hann-windowed 2048-pt Radix-2 FFT -> 32 log-spaced bands (40Hz-14kHz), gentle AGC,
 *   bass/mid/treble/rms separation, spectral-flux kick detection, and IOI-cluster BPM estimation (~40Hz).
 */
const CSHARP_AUDIO_FFT_SOURCE = `
using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace WeSyncAudioFft
{
    internal static class NativeCoreAudio
    {
        public const int ERender = 0;
        public const int EConsole = 0;
        public const int EMultimedia = 1;
        public const uint ClsCtxAll = 0x17;
        public const int AudioClientShareModeShared = 0;
        public const uint AudclntStreamFlagsLoopback = 0x00020000;
        public const uint AudclntBufferFlagsSilent = 0x00000002;

        public const int AudclntEDeviceInvalidated = unchecked((int)0x88890004);
        public const int AudclntEServiceNotRunning = unchecked((int)0x88890010);
        public const int AudclntEEndpointCreateFailed = unchecked((int)0x8889000F);

        [DllImport("winmm.dll", EntryPoint = "timeBeginPeriod")]
        public static extern uint TimeBeginPeriod(uint uPeriod);

        [DllImport("winmm.dll", EntryPoint = "timeEndPeriod")]
        public static extern uint TimeEndPeriod(uint uPeriod);

        public static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        public static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        public static readonly Guid KSDATAFORMAT_SUBTYPE_PCM = new Guid("00000001-0000-0010-8000-00AA00389B71");
        public static readonly Guid KSDATAFORMAT_SUBTYPE_IEEE_FLOAT = new Guid("00000003-0000-0010-8000-00AA00389B71");

        [ComImport]
        [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        public class MMDeviceEnumeratorComObject
        {
        }

        [ComImport]
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IMMDeviceEnumerator
        {
            [PreserveSig]
            int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);

            [PreserveSig]
            int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);

            [PreserveSig]
            int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string pwstrId, out IMMDevice ppDevice);

            [PreserveSig]
            int RegisterEndpointNotificationCallback(IntPtr pClient);

            [PreserveSig]
            int UnregisterEndpointNotificationCallback(IntPtr pClient);
        }

        [ComImport]
        [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IMMDevice
        {
            [PreserveSig]
            int Activate(ref Guid iid, uint dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);

            [PreserveSig]
            int OpenPropertyStore(uint stgmAccess, out IntPtr ppProperties);

            [PreserveSig]
            int GetId(out IntPtr ppstrId);

            [PreserveSig]
            int GetState(out uint pdwState);
        }

        [ComImport]
        [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IAudioClient
        {
            [PreserveSig]
            int Initialize(int ShareMode, uint StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);

            [PreserveSig]
            int GetBufferSize(out uint pNumBufferFrames);

            [PreserveSig]
            int GetStreamLatency(out long phnsLatency);

            [PreserveSig]
            int GetCurrentPadding(out uint pNumPaddingFrames);

            [PreserveSig]
            int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);

            [PreserveSig]
            int GetMixFormat(out IntPtr ppDeviceFormat);

            [PreserveSig]
            int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);

            [PreserveSig]
            int Start();

            [PreserveSig]
            int Stop();

            [PreserveSig]
            int Reset();

            [PreserveSig]
            int SetEventHandle(IntPtr eventHandle);

            [PreserveSig]
            int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
        }

        [ComImport]
        [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        public interface IAudioCaptureClient
        {
            [PreserveSig]
            int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out uint pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);

            [PreserveSig]
            int ReleaseBuffer(uint NumFramesRead);

            [PreserveSig]
            int GetNextPacketSize(out uint pNumFramesInNextPacket);
        }

        public static string ReadDeviceId(IMMDevice device)
        {
            if (device == null) return string.Empty;
            IntPtr ptr = IntPtr.Zero;
            try
            {
                int hr = device.GetId(out ptr);
                if (hr < 0 || ptr == IntPtr.Zero) return string.Empty;
                return Marshal.PtrToStringUni(ptr) ?? string.Empty;
            }
            finally
            {
                if (ptr != IntPtr.Zero) Marshal.FreeCoTaskMem(ptr);
            }
        }

        public static void SafeReleaseCom(object obj)
        {
            if (obj != null && Marshal.IsComObject(obj))
            {
                try { Marshal.FinalReleaseComObject(obj); }
                catch { }
            }
        }
    }

    internal sealed class WaveFormatInfo
    {
        public int Channels;
        public int SampleRate;
        public int BlockAlign;
        public int BitsPerSample;
        public bool IsFloat;
        public bool IsPcm;
    }

    internal sealed class SignalAnalyzer
    {
        public const int FftSize = 2048;
        public const int BandCount = 32;
        private const int HalfFft = FftSize / 2;

        private readonly float[] _ring = new float[FftSize];
        private int _ringPos = 0;

        private readonly double[] _hann = new double[FftSize];
        private readonly int[] _bitRev = new int[FftSize];
        private readonly double[] _cosTable = new double[HalfFft];
        private readonly double[] _sinTable = new double[HalfFft];

        private readonly double[] _re = new double[FftSize];
        private readonly double[] _im = new double[FftSize];
        private readonly double[] _mag = new double[HalfFft];
        private readonly double[] _prevMag = new double[HalfFft];

        private readonly double[] _bands = new double[BandCount];
        private readonly double[] _bandEdges = new double[BandCount + 1];
        private readonly double[] _bandTilts = new double[BandCount];

        private readonly double[] _fluxHistory = new double[28];
        private int _fluxIdx = 0;
        private int _fluxCount = 0;

        private readonly double[] _kickTimes = new double[14];
        private int _kickTimeCount = 0;
        private double _lastKickTimeSec = -10.0;
        private double _lastActiveAudioSec = -10.0;

        private double _agcPeak = 0.22;
        private double _estimatedBpm = 0.0;
        private readonly StringBuilder _sb = new StringBuilder(512);

        public SignalAnalyzer()
        {
            for (int i = 0; i < FftSize; i++)
            {
                _hann[i] = 0.5 * (1.0 - Math.Cos((2.0 * Math.PI * i) / (FftSize - 1)));
            }

            int bits = 0;
            for (int n = FftSize; n > 1; n >>= 1) bits++;
            for (int i = 0; i < FftSize; i++)
            {
                int rev = 0;
                int x = i;
                for (int b = 0; b < bits; b++)
                {
                    rev = (rev << 1) | (x & 1);
                    x >>= 1;
                }
                _bitRev[i] = rev;
            }

            for (int i = 0; i < HalfFft; i++)
            {
                double ang = -2.0 * Math.PI * i / FftSize;
                _cosTable[i] = Math.Cos(ang);
                _sinTable[i] = Math.Sin(ang);
            }

            const double minHz = 40.0;
            const double maxHz = 14000.0;
            double ratio = maxHz / minHz;
            for (int b = 0; b <= BandCount; b++)
            {
                _bandEdges[b] = minHz * Math.Pow(ratio, (double)b / BandCount);
            }
            for (int b = 0; b < BandCount; b++)
            {
                double fCenter = Math.Sqrt(_bandEdges[b] * _bandEdges[b + 1]);
                _bandTilts[b] = Math.Pow(Math.Max(40.0, fCenter) / 180.0, 0.26);
            }
        }

        public void PushSample(float monoSample)
        {
            if (float.IsNaN(monoSample) || float.IsInfinity(monoSample)) monoSample = 0f;
            if (monoSample > 4f) monoSample = 4f;
            else if (monoSample < -4f) monoSample = -4f;
            _ring[_ringPos] = monoSample;
            _ringPos = (_ringPos + 1) & (FftSize - 1);
        }

        public void PushSilence(int sampleCount)
        {
            if (sampleCount >= FftSize)
            {
                Array.Clear(_ring, 0, FftSize);
                _ringPos = 0;
                return;
            }
            for (int i = 0; i < sampleCount; i++)
            {
                _ring[_ringPos] = 0f;
                _ringPos = (_ringPos + 1) & (FftSize - 1);
            }
        }

        private void RunRadix2Fft()
        {
            for (int len = 2; len <= FftSize; len <<= 1)
            {
                int halfLen = len >> 1;
                int step = FftSize / len;
                for (int i = 0; i < FftSize; i += len)
                {
                    int tIdx = 0;
                    for (int j = 0; j < halfLen; j++)
                    {
                        double wRe = _cosTable[tIdx];
                        double wIm = _sinTable[tIdx];
                        tIdx += step;

                        int u = i + j;
                        int v = u + halfLen;

                        double vRe = _re[v] * wRe - _im[v] * wIm;
                        double vIm = _re[v] * wIm + _im[v] * wRe;

                        double uRe = _re[u];
                        double uIm = _im[u];

                        _re[u] = uRe + vRe;
                        _im[u] = uIm + vIm;
                        _re[v] = uRe - vRe;
                        _im[v] = uIm - vIm;
                    }
                }
            }
        }

        private static double Clamp01(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v) || v <= 0.0) return 0.0;
            if (v >= 1.0) return 1.0;
            return v;
        }

        private void RecordKickAndEstimateBpm(double nowSec)
        {
            if (_kickTimeCount < _kickTimes.Length)
            {
                _kickTimes[_kickTimeCount++] = nowSec;
            }
            else
            {
                for (int i = 1; i < _kickTimes.Length; i++)
                {
                    _kickTimes[i - 1] = _kickTimes[i];
                }
                _kickTimes[_kickTimes.Length - 1] = nowSec;
            }

            // Prune kicks older than 12s
            int firstValid = 0;
            while (firstValid < _kickTimeCount && (nowSec - _kickTimes[firstValid]) > 12.0)
            {
                firstValid++;
            }
            if (firstValid > 0)
            {
                int rem = _kickTimeCount - firstValid;
                for (int i = 0; i < rem; i++) _kickTimes[i] = _kickTimes[i + firstValid];
                _kickTimeCount = rem;
            }

            if (_kickTimeCount < 4) return;

            double[] candidates = new double[28];
            int candCount = 0;
            for (int i = 1; i < _kickTimeCount && candCount < candidates.Length; i++)
            {
                double dt = _kickTimes[i] - _kickTimes[i - 1];
                if (dt >= 0.24 && dt <= 1.80)
                {
                    double bpm = 60.0 / dt;
                    while (bpm < 72.0) bpm *= 2.0;
                    while (bpm > 176.0) bpm *= 0.5;
                    candidates[candCount++] = bpm;
                }
            }

            if (candCount < 3) return;

            // Find densest cluster within +/- 4.5 BPM tolerance
            double bestCenter = candidates[0];
            double bestWeight = -1.0;
            for (int i = 0; i < candCount; i++)
            {
                double center = candidates[i];
                double sum = 0.0;
                double weight = 0.0;
                for (int j = 0; j < candCount; j++)
                {
                    double diff = Math.Abs(candidates[j] - center);
                    if (diff <= 4.5)
                    {
                        double w = 1.0 - (diff / 5.0);
                        // Favor more recent intervals slightly
                        w *= (0.75 + 0.25 * ((double)j / candCount));
                        sum += candidates[j] * w;
                        weight += w;
                    }
                }
                if (weight > bestWeight)
                {
                    bestWeight = weight;
                    bestCenter = sum / weight;
                }
            }

            if (_estimatedBpm <= 1.0)
            {
                _estimatedBpm = bestCenter;
            }
            else
            {
                _estimatedBpm = _estimatedBpm * 0.82 + bestCenter * 0.18;
            }
        }

        public string ComputeFrameJson(int sampleRate, double nowSec)
        {
            if (sampleRate < 8000) sampleRate = 48000;

            double sumSq = 0.0;
            int idx = _ringPos;
            for (int i = 0; i < FftSize; i++)
            {
                double s = _ring[idx];
                idx = (idx + 1) & (FftSize - 1);
                sumSq += s * s;

                int rev = _bitRev[i];
                _re[rev] = s * _hann[i];
                _im[rev] = 0.0;
            }

            double rawRms = Math.Sqrt(sumSq / FftSize);
            bool isSilent = rawRms < 0.00045;

            if (isSilent)
            {
                Array.Clear(_bands, 0, BandCount);
                Array.Clear(_prevMag, 0, HalfFft);
                if (nowSec - _lastActiveAudioSec > 4.0)
                {
                    _estimatedBpm = 0.0;
                    _kickTimeCount = 0;
                    _fluxCount = 0;
                }
                return FormatJson(_bands, 0.0, 0.0, 0.0, 0.0, 0.0, _estimatedBpm);
            }

            _lastActiveAudioSec = nowSec;
            RunRadix2Fft();

            double normScale = 4.0 / FftSize; // Hann coherent gain compensation
            for (int k = 0; k < HalfFft; k++)
            {
                double r = _re[k];
                double im = _im[k];
                _mag[k] = Math.Sqrt(r * r + im * im) * normScale;
            }

            double binHz = (double)sampleRate / FftSize;
            double maxBandRaw = 0.0;

            for (int b = 0; b < BandCount; b++)
            {
                double fLo = _bandEdges[b];
                double fHi = _bandEdges[b + 1];
                double exactLo = fLo / binHz;
                double exactHi = fHi / binHz;
                int kLo = (int)Math.Floor(exactLo);
                int kHi = (int)Math.Ceiling(exactHi);
                if (kLo < 1) kLo = 1;
                if (kHi >= HalfFft) kHi = HalfFft - 1;
                if (kHi < kLo) kHi = kLo;

                double energy;
                if (kHi - kLo <= 1)
                {
                    double centerBin = 0.5 * (exactLo + exactHi);
                    int k0 = (int)Math.Floor(centerBin);
                    if (k0 < 1) k0 = 1;
                    if (k0 >= HalfFft - 1) k0 = HalfFft - 2;
                    double frac = centerBin - k0;
                    if (frac < 0.0) frac = 0.0;
                    if (frac > 1.0) frac = 1.0;
                    energy = _mag[k0] * (1.0 - frac) + _mag[k0 + 1] * frac;
                }
                else
                {
                    double sumPow = 0.0;
                    double peakBin = 0.0;
                    int count = 0;
                    for (int k = kLo; k <= kHi; k++)
                    {
                        double m = _mag[k];
                        sumPow += m * m;
                        if (m > peakBin) peakBin = m;
                        count++;
                    }
                    double rmsBand = Math.Sqrt(sumPow / Math.Max(1, count));
                    energy = rmsBand * 0.65 + peakBin * 0.35;
                }

                double tilted = energy * _bandTilts[b];
                _bands[b] = tilted;
                if (tilted > maxBandRaw) maxBandRaw = tilted;
            }

            // Gentle AGC: adapts slowly to quiet acoustic vs loud Phonk without pumping noise
            double targetPeak = Math.Max(0.11, maxBandRaw);
            if (targetPeak > _agcPeak)
            {
                _agcPeak = _agcPeak * 0.84 + targetPeak * 0.16;
            }
            else
            {
                _agcPeak = _agcPeak * 0.992 + targetPeak * 0.008;
            }
            if (_agcPeak < 0.10) _agcPeak = 0.10;
            if (_agcPeak > 1.80) _agcPeak = 1.80;

            double gain = Math.Min(3.2, Math.Max(0.45, 0.55 / _agcPeak));
            for (int b = 0; b < BandCount; b++)
            {
                double scaled = _bands[b] * gain;
                // Smooth perceptual compression so loud peaks keep headroom while details shine
                double compressed = Math.Log(1.0 + scaled * 3.6) / Math.Log(4.6);
                _bands[b] = Clamp01(compressed);
            }

            double bassSum = 0.0;
            for (int b = 0; b < 10; b++) bassSum += _bands[b];
            double bass = Clamp01(bassSum / 10.0);

            double midSum = 0.0;
            for (int b = 10; b < 23; b++) midSum += _bands[b];
            double mid = Clamp01(midSum / 13.0);

            double trebleSum = 0.0;
            for (int b = 23; b < BandCount; b++) trebleSum += _bands[b];
            double treble = Clamp01(trebleSum / (BandCount - 23));

            double rms = Clamp01(rawRms * Math.Min(2.8, Math.Max(0.85, gain * 1.15)));

            // Kick detection via half-wave rectified spectral flux on low bins (40Hz - 180Hz)
            int kickLo = Math.Max(1, (int)Math.Floor(40.0 / binHz));
            int kickHi = Math.Min(HalfFft - 1, Math.Max(kickLo + 1, (int)Math.Ceiling(180.0 / binHz)));
            double flux = 0.0;
            for (int k = kickLo; k <= kickHi; k++)
            {
                double diff = _mag[k] - _prevMag[k];
                if (diff > 0.0) flux += diff;
            }
            Array.Copy(_mag, _prevMag, HalfFft);

            double fluxMean = 0.0;
            for (int i = 0; i < _fluxCount; i++) fluxMean += _fluxHistory[i];
            if (_fluxCount > 0) fluxMean /= _fluxCount;

            double fluxVar = 0.0;
            for (int i = 0; i < _fluxCount; i++)
            {
                double d = _fluxHistory[i] - fluxMean;
                fluxVar += d * d;
            }
            double fluxStd = _fluxCount > 1 ? Math.Sqrt(fluxVar / _fluxCount) : 0.0;

            _fluxHistory[_fluxIdx] = flux;
            _fluxIdx = (_fluxIdx + 1) % _fluxHistory.Length;
            if (_fluxCount < _fluxHistory.Length) _fluxCount++;

            double kick = 0.0;
            double threshold = Math.Max(fluxMean * 1.42, fluxMean + Math.Max(0.014, 1.38 * fluxStd));
            if (_fluxCount >= 6 && bass > 0.14 && rawRms > 0.004 && flux > threshold && (nowSec - _lastKickTimeSec) >= 0.22)
            {
                _lastKickTimeSec = nowSec;
                double excess = (flux - threshold) / Math.Max(0.02, threshold);
                kick = Clamp01(0.55 + Math.Min(0.45, excess * 0.45));
                RecordKickAndEstimateBpm(nowSec);
            }

            return FormatJson(_bands, bass, mid, treble, rms, kick, _estimatedBpm);
        }

        private string FormatJson(double[] bands, double bass, double mid, double treble, double rms, double kick, double bpm)
        {
            _sb.Length = 0;
            _sb.Append("{\\"type\\":\\"audio\\",\\"bands\\":[");
            for (int i = 0; i < BandCount; i++)
            {
                if (i > 0) _sb.Append(',');
                _sb.Append(bands[i].ToString("0.###", CultureInfo.InvariantCulture));
            }
            _sb.Append("],\\"bass\\":");
            _sb.Append(bass.ToString("0.###", CultureInfo.InvariantCulture));
            _sb.Append(",\\"mid\\":");
            _sb.Append(mid.ToString("0.###", CultureInfo.InvariantCulture));
            _sb.Append(",\\"treble\\":");
            _sb.Append(treble.ToString("0.###", CultureInfo.InvariantCulture));
            _sb.Append(",\\"rms\\":");
            _sb.Append(rms.ToString("0.###", CultureInfo.InvariantCulture));
            _sb.Append(",\\"kick\\":");
            _sb.Append(kick.ToString("0.###", CultureInfo.InvariantCulture));
            _sb.Append(",\\"bpm\\":");
            _sb.Append(Math.Round(bpm, 1).ToString("0.#", CultureInfo.InvariantCulture));
            _sb.Append('}');
            return _sb.ToString();
        }
    }

    internal static class Program
    {
        private static volatile bool _stopRequested = false;

        private static WaveFormatInfo ParseWaveFormat(IntPtr pFormat)
        {
            ushort formatTag = (ushort)Marshal.ReadInt16(pFormat, 0);
            ushort channels = (ushort)Marshal.ReadInt16(pFormat, 2);
            int sampleRate = Marshal.ReadInt32(pFormat, 4);
            ushort blockAlign = (ushort)Marshal.ReadInt16(pFormat, 12);
            ushort bitsPerSample = (ushort)Marshal.ReadInt16(pFormat, 14);
            ushort cbSize = (ushort)Marshal.ReadInt16(pFormat, 16);

            bool isFloat = (formatTag == 3);
            bool isPcm = (formatTag == 1);

            if (formatTag == 0xFFFE && cbSize >= 22)
            {
                byte[] guidBytes = new byte[16];
                Marshal.Copy(new IntPtr(pFormat.ToInt64() + 24), guidBytes, 0, 16);
                Guid subFormat = new Guid(guidBytes);
                if (subFormat == NativeCoreAudio.KSDATAFORMAT_SUBTYPE_IEEE_FLOAT) isFloat = true;
                else if (subFormat == NativeCoreAudio.KSDATAFORMAT_SUBTYPE_PCM) isPcm = true;
            }

            WaveFormatInfo info = new WaveFormatInfo();
            info.Channels = Math.Max(1, (int)channels);
            info.SampleRate = sampleRate > 0 ? sampleRate : 48000;
            info.BlockAlign = Math.Max(1, (int)blockAlign);
            info.BitsPerSample = bitsPerSample;
            info.IsFloat = isFloat;
            info.IsPcm = isPcm;
            return info;
        }

        private static bool IsParentAlive(int parentPid)
        {
            if (parentPid <= 0) return true;
            try
            {
                using (Process p = Process.GetProcessById(parentPid))
                {
                    return !p.HasExited;
                }
            }
            catch
            {
                return false;
            }
        }

        private static string GetCurrentDefaultDeviceId(NativeCoreAudio.IMMDeviceEnumerator enumerator)
        {
            NativeCoreAudio.IMMDevice dev = null;
            try
            {
                int hr = enumerator.GetDefaultAudioEndpoint(NativeCoreAudio.ERender, NativeCoreAudio.EMultimedia, out dev);
                if (hr < 0 || dev == null)
                {
                    hr = enumerator.GetDefaultAudioEndpoint(NativeCoreAudio.ERender, NativeCoreAudio.EConsole, out dev);
                }
                if (hr < 0 || dev == null) return string.Empty;
                return NativeCoreAudio.ReadDeviceId(dev);
            }
            catch
            {
                return string.Empty;
            }
            finally
            {
                NativeCoreAudio.SafeReleaseCom(dev);
            }
        }

        [MTAThread]
        public static int Main(string[] args)
        {
            int parentPid = 0;
            int targetIntervalMs = 25; // ~40 Hz

            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--parent-pid" && i + 1 < args.Length)
                {
                    int.TryParse(args[i + 1], out parentPid);
                    i++;
                }
                else if (args[i] == "--interval-ms" && i + 1 < args.Length)
                {
                    int parsed;
                    if (int.TryParse(args[i + 1], out parsed) && parsed >= 20 && parsed <= 50)
                    {
                        targetIntervalMs = parsed;
                    }
                    i++;
                }
            }

            Console.OutputEncoding = new UTF8Encoding(false);
            Console.CancelKeyPress += delegate(object sender, ConsoleCancelEventArgs e)
            {
                e.Cancel = true;
                _stopRequested = true;
            };

            SignalAnalyzer analyzer = new SignalAnalyzer();
            Stopwatch clock = Stopwatch.StartNew();
            byte[] rawBuf = new byte[65536];
            float[] floatBuf = new float[16384];

            bool timerRaised = false;
            try
            {
                if (NativeCoreAudio.TimeBeginPeriod(4) == 0) timerRaised = true;
            }
            catch { }

            try
            {
            while (!_stopRequested)
            {
                if (!IsParentAlive(parentPid)) break;

                NativeCoreAudio.IMMDeviceEnumerator enumerator = null;
                NativeCoreAudio.IMMDevice device = null;
                NativeCoreAudio.IAudioClient audioClient = null;
                NativeCoreAudio.IAudioCaptureClient captureClient = null;
                IntPtr pFormat = IntPtr.Zero;
                bool clientStarted = false;

                try
                {
                    enumerator = (NativeCoreAudio.IMMDeviceEnumerator)new NativeCoreAudio.MMDeviceEnumeratorComObject();
                    int hr = enumerator.GetDefaultAudioEndpoint(NativeCoreAudio.ERender, NativeCoreAudio.EMultimedia, out device);
                    if (hr < 0 || device == null)
                    {
                        hr = enumerator.GetDefaultAudioEndpoint(NativeCoreAudio.ERender, NativeCoreAudio.EConsole, out device);
                    }
                    if (hr < 0 || device == null)
                    {
                        Console.Error.WriteLine("[AUDIO_STATUS] no_device");
                        Console.Error.Flush();
                        Thread.Sleep(1500);
                        continue;
                    }

                    string activeDeviceId = NativeCoreAudio.ReadDeviceId(device);
                    object clientObj;
                    Guid iidAudioClient = NativeCoreAudio.IID_IAudioClient;
                    hr = device.Activate(ref iidAudioClient, NativeCoreAudio.ClsCtxAll, IntPtr.Zero, out clientObj);
                    if (hr < 0 || clientObj == null)
                    {
                        Marshal.ThrowExceptionForHR(hr);
                    }
                    audioClient = (NativeCoreAudio.IAudioClient)clientObj;

                    hr = audioClient.GetMixFormat(out pFormat);
                    if (hr < 0 || pFormat == IntPtr.Zero)
                    {
                        Marshal.ThrowExceptionForHR(hr);
                    }

                    WaveFormatInfo fmt = ParseWaveFormat(pFormat);
                    long bufferDuration100Ns = 500000; // 50ms buffer
                    hr = audioClient.Initialize(
                        NativeCoreAudio.AudioClientShareModeShared,
                        NativeCoreAudio.AudclntStreamFlagsLoopback,
                        bufferDuration100Ns,
                        0,
                        pFormat,
                        IntPtr.Zero
                    );
                    if (hr < 0)
                    {
                        Marshal.ThrowExceptionForHR(hr);
                    }

                    object capObj;
                    Guid iidCapture = NativeCoreAudio.IID_IAudioCaptureClient;
                    hr = audioClient.GetService(ref iidCapture, out capObj);
                    if (hr < 0 || capObj == null)
                    {
                        Marshal.ThrowExceptionForHR(hr);
                    }
                    captureClient = (NativeCoreAudio.IAudioCaptureClient)capObj;

                    hr = audioClient.Start();
                    if (hr < 0)
                    {
                        Marshal.ThrowExceptionForHR(hr);
                    }
                    clientStarted = true;

                    Console.Error.WriteLine(string.Format(
                        CultureInfo.InvariantCulture,
                        "[AUDIO_STATUS] connected rate={0} ch={1} bits={2} float={3} id={4}",
                        fmt.SampleRate, fmt.Channels, fmt.BitsPerSample, fmt.IsFloat ? 1 : 0, activeDeviceId));
                    Console.Error.Flush();

                    long nextEmitMs = clock.ElapsedMilliseconds + targetIntervalMs;
                    long lastPacketMs = clock.ElapsedMilliseconds;
                    long lastDeviceCheckMs = lastPacketMs;
                    long lastParentCheckMs = lastPacketMs;
                    bool reconnectNeeded = false;

                    while (!_stopRequested && !reconnectNeeded)
                    {
                        uint packetFrames = 0;
                        hr = captureClient.GetNextPacketSize(out packetFrames);
                        if (hr < 0)
                        {
                            if (hr == NativeCoreAudio.AudclntEDeviceInvalidated ||
                                hr == NativeCoreAudio.AudclntEServiceNotRunning ||
                                hr == NativeCoreAudio.AudclntEEndpointCreateFailed)
                            {
                                reconnectNeeded = true;
                                break;
                            }
                            Marshal.ThrowExceptionForHR(hr);
                        }

                        bool gotAnyPacket = false;
                        while (packetFrames > 0)
                        {
                            IntPtr dataPtr;
                            uint framesAvailable;
                            uint flags;
                            ulong devPos;
                            ulong qpcPos;

                            hr = captureClient.GetBuffer(out dataPtr, out framesAvailable, out flags, out devPos, out qpcPos);
                            if (hr < 0)
                            {
                                if (hr == NativeCoreAudio.AudclntEDeviceInvalidated ||
                                    hr == NativeCoreAudio.AudclntEServiceNotRunning)
                                {
                                    reconnectNeeded = true;
                                    break;
                                }
                                Marshal.ThrowExceptionForHR(hr);
                            }

                            try
                            {
                                if (framesAvailable > 0)
                                {
                                    gotAnyPacket = true;
                                    if ((flags & NativeCoreAudio.AudclntBufferFlagsSilent) != 0 || dataPtr == IntPtr.Zero)
                                    {
                                        analyzer.PushSilence((int)framesAvailable);
                                    }
                                    else
                                    {
                                        int totalBytes = (int)(framesAvailable * fmt.BlockAlign);
                                        if (totalBytes > rawBuf.Length) rawBuf = new byte[totalBytes];
                                        Marshal.Copy(dataPtr, rawBuf, 0, totalBytes);

                                        int ch = fmt.Channels;
                                        float invCh = 1.0f / ch;
                                        if (fmt.IsFloat && fmt.BitsPerSample == 32)
                                        {
                                            int totalFloats = totalBytes >> 2;
                                            if (totalFloats > floatBuf.Length) floatBuf = new float[totalFloats];
                                            Buffer.BlockCopy(rawBuf, 0, floatBuf, 0, totalBytes);
                                            int fi = 0;
                                            for (uint f = 0; f < framesAvailable; f++)
                                            {
                                                float sum = 0f;
                                                for (int c = 0; c < ch; c++) sum += floatBuf[fi++];
                                                analyzer.PushSample(sum * invCh);
                                            }
                                        }
                                        else if (fmt.IsPcm && fmt.BitsPerSample == 16)
                                        {
                                            int bi = 0;
                                            for (uint f = 0; f < framesAvailable; f++)
                                            {
                                                float sum = 0f;
                                                for (int c = 0; c < ch; c++)
                                                {
                                                    short s = (short)(rawBuf[bi] | (rawBuf[bi + 1] << 8));
                                                    bi += 2;
                                                    sum += s * (1.0f / 32768.0f);
                                                }
                                                analyzer.PushSample(sum * invCh);
                                            }
                                        }
                                        else if (fmt.IsPcm && fmt.BitsPerSample == 24)
                                        {
                                            int bi = 0;
                                            for (uint f = 0; f < framesAvailable; f++)
                                            {
                                                float sum = 0f;
                                                for (int c = 0; c < ch; c++)
                                                {
                                                    int s24 = (rawBuf[bi] | (rawBuf[bi + 1] << 8) | (rawBuf[bi + 2] << 16));
                                                    if ((s24 & 0x800000) != 0) s24 |= unchecked((int)0xFF000000);
                                                    bi += 3;
                                                    sum += s24 * (1.0f / 8388608.0f);
                                                }
                                                analyzer.PushSample(sum * invCh);
                                            }
                                        }
                                        else if (fmt.IsPcm && fmt.BitsPerSample == 32)
                                        {
                                            int bi = 0;
                                            for (uint f = 0; f < framesAvailable; f++)
                                            {
                                                float sum = 0f;
                                                for (int c = 0; c < ch; c++)
                                                {
                                                    int s32 = BitConverter.ToInt32(rawBuf, bi);
                                                    bi += 4;
                                                    sum += (float)(s32 / 2147483648.0);
                                                }
                                                analyzer.PushSample(sum * invCh);
                                            }
                                        }
                                        else
                                        {
                                            analyzer.PushSilence((int)framesAvailable);
                                        }
                                    }
                                }
                            }
                            finally
                            {
                                captureClient.ReleaseBuffer(framesAvailable);
                            }

                            hr = captureClient.GetNextPacketSize(out packetFrames);
                            if (hr < 0)
                            {
                                reconnectNeeded = true;
                                break;
                            }
                        }

                        long nowMs = clock.ElapsedMilliseconds;
                        if (gotAnyPacket)
                        {
                            lastPacketMs = nowMs;
                        }
                        else if (nowMs - lastPacketMs >= 35)
                        {
                            // WASAPI loopback stops delivering packets during pure output silence:
                            // advance silence into the ring buffer so RMS & spectrum decay cleanly to 0.
                            int silentSamples = (int)((nowMs - lastPacketMs) * fmt.SampleRate / 1000L);
                            if (silentSamples > 0)
                            {
                                analyzer.PushSilence(Math.Min(SignalAnalyzer.FftSize, silentSamples));
                                lastPacketMs = nowMs;
                            }
                        }

                        if (nowMs >= nextEmitMs)
                        {
                            nextEmitMs += targetIntervalMs;
                            if (nextEmitMs < nowMs - targetIntervalMs)
                            {
                                nextEmitMs = nowMs + targetIntervalMs;
                            }
                            string json = analyzer.ComputeFrameJson(fmt.SampleRate, nowMs / 1000.0);
                            try
                            {
                                Console.WriteLine(json);
                            }
                            catch (IOException)
                            {
                                _stopRequested = true;
                                break;
                            }
                        }

                        if (nowMs - lastDeviceCheckMs >= 1500)
                        {
                            lastDeviceCheckMs = nowMs;
                            string currentId = GetCurrentDefaultDeviceId(enumerator);
                            if (!string.IsNullOrEmpty(currentId) && !string.Equals(currentId, activeDeviceId, StringComparison.OrdinalIgnoreCase))
                            {
                                Console.Error.WriteLine("[AUDIO_STATUS] device_changed");
                                Console.Error.Flush();
                                reconnectNeeded = true;
                                break;
                            }
                        }

                        if (nowMs - lastParentCheckMs >= 1000)
                        {
                            lastParentCheckMs = nowMs;
                            if (!IsParentAlive(parentPid))
                            {
                                _stopRequested = true;
                                break;
                            }
                        }

                        Thread.Sleep(6);
                    }
                }
                catch (Exception ex)
                {
                    Console.Error.WriteLine("[AUDIO_ERROR] " + ex.Message);
                    Console.Error.Flush();
                }
                finally
                {
                    if (clientStarted && audioClient != null)
                    {
                        try { audioClient.Stop(); } catch { }
                    }
                    if (pFormat != IntPtr.Zero)
                    {
                        Marshal.FreeCoTaskMem(pFormat);
                        pFormat = IntPtr.Zero;
                    }
                    NativeCoreAudio.SafeReleaseCom(captureClient);
                    NativeCoreAudio.SafeReleaseCom(audioClient);
                    NativeCoreAudio.SafeReleaseCom(device);
                    NativeCoreAudio.SafeReleaseCom(enumerator);
                }

                if (!_stopRequested)
                {
                    Thread.Sleep(700);
                }
            }
            }
            finally
            {
                if (timerRaised)
                {
                    try { NativeCoreAudio.TimeEndPeriod(4); } catch { }
                }
            }

            return 0;
        }
    }
}
`;

function isAudioDisabled(env = process.env) {
    const raw = String((env && env.WE_SYNC_DISABLE_AUDIO) || "").trim().toLowerCase();
    return raw === "1" || raw === "true" || raw === "yes";
}

function findCscPath() {
    const winDir = process.env.WINDIR || "C:\\Windows";
    const candidates = [
        path.join(winDir, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
        path.join(winDir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe")
    ];
    for (const c of candidates) {
        if (fs.existsSync(c)) return c;
    }
    return "";
}

function clampFinite(val, min, max, fallback = 0) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    if (n < min) return min;
    if (n > max) return max;
    return n;
}

function round3(n) {
    return Math.round(n * 1000) / 1000;
}

function sanitizeAudioPayload(raw) {
    if (!raw || typeof raw !== "object" || raw.type !== "audio") return null;
    if (!Array.isArray(raw.bands)) return null;

    const bands = new Array(AUDIO_BAND_COUNT);
    for (let i = 0; i < AUDIO_BAND_COUNT; i++) {
        bands[i] = round3(clampFinite(raw.bands[i], 0, 1, 0));
    }

    return {
        type: "audio",
        bands,
        bass: round3(clampFinite(raw.bass, 0, 1, 0)),
        mid: round3(clampFinite(raw.mid, 0, 1, 0)),
        treble: round3(clampFinite(raw.treble, 0, 1, 0)),
        rms: round3(clampFinite(raw.rms, 0, 1, 0)),
        kick: round3(clampFinite(raw.kick, 0, 1, 0)),
        bpm: Math.round(clampFinite(raw.bpm, 0, 300, 0) * 10) / 10
    };
}

class AudioFftBridge {
    constructor(options = {}) {
        this.ensureCacheDir = typeof options.ensureCacheDir === "function"
            ? options.ensureCacheDir
            : () => {
                const dir = (process.env.WE_SYNC_CACHE_DIR || "").trim()
                    || path.join(process.env.TEMP || "C:\\Windows\\Temp", "spotify_we_cache");
                if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
                return dir;
            };
        this.onFrame = typeof options.onFrame === "function" ? options.onFrame : () => {};
        this.intervalMs = Number.isInteger(options.intervalMs) ? options.intervalMs : 25;
        this.stopGraceMs = Number.isInteger(options.stopGraceMs) ? options.stopGraceMs : DEFAULT_STOP_GRACE_MS;

        this.clientCount = 0;
        this.proc = null;
        this.compilePromise = null;
        this.stopTimer = null;
        this.restartTimer = null;
        this.restartAttempts = 0;
        this.stdoutBuffer = "";

        this.state = isAudioDisabled() ? "disabled" : "idle";
        this.exePath = "";
        this.deviceInfo = "";
        this.lastError = null;
        this.framesEmitted = 0;
        this.lastFrameAt = 0;
        this.lastMetrics = null;
        this.fps = 0;
        this._fpsWindowStart = 0;
        this._fpsWindowFrames = 0;
    }

    getSourceHash() {
        return crypto.createHash("sha256").update(CSHARP_AUDIO_FFT_SOURCE, "utf8").digest("hex").slice(0, 16);
    }

    ensureCompiled() {
        if (isAudioDisabled()) {
            this.state = "disabled";
            return Promise.resolve("");
        }
        if (process.platform !== "win32") {
            this.state = "disabled";
            this.lastError = "WASAPI loopback is only available on Windows.";
            return Promise.resolve("");
        }
        if (this.compilePromise) return this.compilePromise;

        this.compilePromise = new Promise((resolve, reject) => {
            try {
                const cacheDir = this.ensureCacheDir();
                const exePath = path.join(cacheDir, "we_audio_fft.exe");
                const hashPath = path.join(cacheDir, "we_audio_fft.sha256");
                const srcPath = path.join(cacheDir, "we_audio_fft.cs");
                const tmpExePath = path.join(cacheDir, `we_audio_fft.${process.pid}.${Date.now()}.tmp.exe`);
                const expectedHash = this.getSourceHash();

                this.exePath = exePath;
                if (fs.existsSync(exePath) && fs.existsSync(hashPath)) {
                    try {
                        const existingHash = fs.readFileSync(hashPath, "utf8").trim();
                        const stat = fs.statSync(exePath);
                        if (existingHash === expectedHash && stat.size > 4096) {
                            return resolve(exePath);
                        }
                    } catch (_) {}
                }

                const cscPath = findCscPath();
                if (!cscPath) {
                    const err = new Error("Microsoft .NET csc.exe not found on this machine.");
                    this.state = "error";
                    this.lastError = err.message;
                    return reject(err);
                }

                this.state = "compiling";
                fs.writeFileSync(srcPath, CSHARP_AUDIO_FFT_SOURCE, "utf8");

                execFile(
                    cscPath,
                    [
                        "/nologo",
                        "/optimize+",
                        "/target:exe",
                        "/platform:anycpu",
                        `/out:${tmpExePath}`,
                        srcPath
                    ],
                    { windowsHide: true, timeout: 30000 },
                    (err, stdout, stderr) => {
                        try { if (fs.existsSync(srcPath)) fs.unlinkSync(srcPath); } catch (_) {}
                        if (err) {
                            try { if (fs.existsSync(tmpExePath)) fs.unlinkSync(tmpExePath); } catch (_) {}
                            const detail = ((stdout || "") + "\n" + (stderr || "")).trim().split(/\r?\n/).slice(-4).join(" | ");
                            const compErr = new Error(`csc.exe compile failed: ${detail || err.message}`);
                            this.state = "error";
                            this.lastError = compErr.message;
                            return reject(compErr);
                        }

                        try {
                            if (fs.existsSync(exePath)) {
                                try { fs.unlinkSync(exePath); } catch (_) {}
                            }
                            if (fs.existsSync(exePath)) {
                                // Existing binary is still locked by another running instance; reuse it safely
                                try { if (fs.existsSync(tmpExePath)) fs.unlinkSync(tmpExePath); } catch (_) {}
                                return resolve(exePath);
                            }
                            fs.renameSync(tmpExePath, exePath);
                            fs.writeFileSync(hashPath, expectedHash, "utf8");
                            this.lastError = null;
                            resolve(exePath);
                        } catch (renameErr) {
                            try { if (fs.existsSync(tmpExePath)) fs.unlinkSync(tmpExePath); } catch (_) {}
                            this.state = "error";
                            this.lastError = renameErr.message;
                            reject(renameErr);
                        }
                    }
                );
            } catch (syncErr) {
                this.state = "error";
                this.lastError = syncErr.message;
                reject(syncErr);
            }
        }).finally(() => {
            this.compilePromise = null;
        });

        return this.compilePromise;
    }

    setClientCount(count) {
        this.clientCount = Math.max(0, Number(count) || 0);
        if (isAudioDisabled()) {
            this.state = "disabled";
            this.stop(true);
            return;
        }

        if (this.clientCount > 0) {
            if (this.stopTimer) {
                clearTimeout(this.stopTimer);
                this.stopTimer = null;
            }
            this.start();
        } else {
            if (this.restartTimer) {
                clearTimeout(this.restartTimer);
                this.restartTimer = null;
            }
            if (!this.proc) {
                this.state = "idle";
                this.fps = 0;
                return;
            }
            if (!this.stopTimer) {
                this.stopTimer = setTimeout(() => {
                    this.stopTimer = null;
                    if (this.clientCount === 0) {
                        this.stop(true);
                    }
                }, this.stopGraceMs);
                if (typeof this.stopTimer.unref === "function") this.stopTimer.unref();
            }
        }
    }

    start() {
        if (isAudioDisabled()) {
            this.state = "disabled";
            return;
        }
        if (this.proc || this.clientCount <= 0) return;

        this.ensureCompiled()
            .then((exePath) => {
                if (!exePath || this.proc || this.clientCount <= 0 || isAudioDisabled()) {
                    if (!this.proc && !isAudioDisabled()) this.state = "idle";
                    return;
                }
                this._spawnHelper(exePath);
            })
            .catch((err) => {
                console.error("[Audio-FFT]", err.message);
            });
    }

    _spawnHelper(exePath) {
        if (this.proc || this.clientCount <= 0) return;
        this.stdoutBuffer = "";
        this._fpsWindowStart = Date.now();
        this._fpsWindowFrames = 0;

        let child;
        try {
            child = spawn(
                exePath,
                ["--parent-pid", String(process.pid), "--interval-ms", String(this.intervalMs)],
                {
                    windowsHide: true,
                    stdio: ["ignore", "pipe", "pipe"]
                }
            );
        } catch (err) {
            this.state = "error";
            this.lastError = err.message;
            console.error("[Audio-FFT] Spawn error:", err.message);
            return;
        }

        this.proc = child;
        this.state = "running";
        this.lastError = null;
        console.log(`[Audio-FFT] Started WASAPI loopback bridge (PID ${child.pid})`);

        if (child.stdout) {
            child.stdout.on("data", (chunk) => {
                this.stdoutBuffer += chunk.toString("utf8");
                if (this.stdoutBuffer.length > 65536) {
                    const lastNl = this.stdoutBuffer.lastIndexOf("\n");
                    this.stdoutBuffer = lastNl >= 0 ? this.stdoutBuffer.slice(lastNl + 1) : "";
                }
                let nlIdx;
                while ((nlIdx = this.stdoutBuffer.indexOf("\n")) !== -1) {
                    const line = this.stdoutBuffer.slice(0, nlIdx).trim();
                    this.stdoutBuffer = this.stdoutBuffer.slice(nlIdx + 1);
                    if (!line || line[0] !== "{") continue;
                    try {
                        const parsed = JSON.parse(line);
                        const clean = sanitizeAudioPayload(parsed);
                        if (clean) {
                            this.restartAttempts = 0;
                            this.framesEmitted++;
                            const now = Date.now();
                            this.lastFrameAt = now;
                            this.lastMetrics = {
                                bass: clean.bass,
                                mid: clean.mid,
                                treble: clean.treble,
                                rms: clean.rms,
                                kick: clean.kick,
                                bpm: clean.bpm
                            };
                            this._fpsWindowFrames++;
                            const elapsed = now - this._fpsWindowStart;
                            if (elapsed >= 1000) {
                                this.fps = Math.round((this._fpsWindowFrames * 1000) / elapsed);
                                this._fpsWindowStart = now;
                                this._fpsWindowFrames = 0;
                            }
                            this.onFrame(clean);
                        }
                    } catch (_) {}
                }
            });
            child.stdout.on("error", () => {});
        }

        if (child.stderr) {
            child.stderr.on("data", (chunk) => {
                const text = chunk.toString("utf8").trim();
                if (!text) return;
                for (const line of text.split(/\r?\n/)) {
                    const trimmed = line.trim();
                    if (trimmed.startsWith("[AUDIO_STATUS]")) {
                        this.deviceInfo = trimmed.replace("[AUDIO_STATUS]", "").trim();
                    } else if (trimmed.startsWith("[AUDIO_ERROR]")) {
                        this.lastError = trimmed.replace("[AUDIO_ERROR]", "").trim();
                    }
                }
            });
            child.stderr.on("error", () => {});
        }

        child.on("error", (err) => {
            if (this.proc === child) this.proc = null;
            this.state = "error";
            this.lastError = err.message;
            this.fps = 0;
        });

        child.on("close", (code) => {
            const wasActive = this.proc === child;
            if (wasActive) this.proc = null;
            this.fps = 0;

            if (this.clientCount > 0 && !isAudioDisabled()) {
                this.state = "idle";
                const delay = Math.min(8000, 1000 * Math.pow(2, Math.min(this.restartAttempts, 3)));
                this.restartAttempts++;
                if (code !== 0 && code !== null) {
                    this.lastError = `we_audio_fft.exe exited with code ${code}`;
                }
                if (!this.restartTimer) {
                    this.restartTimer = setTimeout(() => {
                        this.restartTimer = null;
                        if (this.clientCount > 0 && !isAudioDisabled()) {
                            this.start();
                        }
                    }, delay);
                    if (typeof this.restartTimer.unref === "function") this.restartTimer.unref();
                }
            } else {
                this.state = isAudioDisabled() ? "disabled" : "idle";
            }
        });
    }

    stop(immediate = false) {
        if (this.stopTimer) {
            clearTimeout(this.stopTimer);
            this.stopTimer = null;
        }
        if (this.restartTimer) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        if (this.proc) {
            const child = this.proc;
            this.proc = null;
            try {
                child.kill(immediate ? "SIGKILL" : "SIGTERM");
            } catch (_) {}
            console.log("[Audio-FFT] Stopped WASAPI loopback bridge (0% idle CPU)");
        }
        this.fps = 0;
        this.state = isAudioDisabled() ? "disabled" : "idle";
    }

    getStatus() {
        const disabled = isAudioDisabled();
        const active = Boolean(this.proc && !this.proc.killed && !disabled);
        return {
            enabled: !disabled,
            state: disabled ? "disabled" : this.state,
            active,
            pid: active && this.proc ? this.proc.pid : null,
            exePath: this.exePath || "",
            fps: active ? this.fps : 0,
            framesEmitted: this.framesEmitted,
            lastFrameAt: this.lastFrameAt || null,
            device: this.deviceInfo || "",
            lastMetrics: active ? this.lastMetrics : null,
            lastError: this.lastError
        };
    }
}

module.exports = {
    AUDIO_BAND_COUNT,
    CSHARP_AUDIO_FFT_SOURCE,
    AudioFftBridge,
    isAudioDisabled,
    findCscPath,
    sanitizeAudioPayload
};
