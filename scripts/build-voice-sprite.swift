import AVFoundation
import Foundation

// Usage: swift scripts/build-voice-sprite.swift
// Generates public/voices/guandan.m4a + public/voices/guandan.json

let entries: [(String, String)] = [
  ("s2", "二"), ("s3", "三"), ("s4", "四"), ("s5", "五"), ("s6", "六"),
  ("s7", "七"), ("s8", "八"), ("s9", "九"), ("s10", "十"),
  ("s11", "勾"), ("s12", "圈"), ("s13", "凯"), ("s14", "尖"),
  ("s15", "小王"), ("s16", "大王"),

  ("p2", "对二"), ("p3", "对三"), ("p4", "对四"), ("p5", "对五"), ("p6", "对六"),
  ("p7", "对七"), ("p8", "对八"), ("p9", "对九"), ("p10", "对十"),
  ("p11", "对勾"), ("p12", "对圈"), ("p13", "对凯"), ("p14", "对尖"),
  ("p15", "对小王"), ("p16", "对大王"),

  ("t2", "三个二"), ("t3", "三个三"), ("t4", "三个四"), ("t5", "三个五"), ("t6", "三个六"),
  ("t7", "三个七"), ("t8", "三个八"), ("t9", "三个九"), ("t10", "三个十"),
  ("t11", "三个勾"), ("t12", "三个圈"), ("t13", "三个凯"), ("t14", "三个尖"),

  ("fullHouse", "三带二"),
  ("straight", "顺子"),
  ("tube", "三连对"),
  ("plate", "钢板"),
  // 避免苹果中文 TTS 将多音字「炸(zhá/zhà)弹(tán/dàn)」误读，使用严格单音字「诈(zhà)旦(dàn)」保证发音为 ZhàDàn
  ("bomb4", "诈旦"),
  ("bomb5", "五诈"),
  ("bomb6", "六诈"),
  ("bombBig", "超级诈旦"),
  ("straightFlush", "同花顺"),
  ("kingBomb", "四大天王"),

  ("pass", "不要"),
  ("catchWind", "接风"),
  ("tribute", "进贡"),
  ("returnTribute", "还贡"),
  ("antiTribute", "抗贡"),
  ("rem1", "报单"),
  ("rem2", "报双"),
  ("rem3", "剩三张"),
  ("rem4", "剩四张"),
  ("rem5", "剩五张"),
  ("rem6", "剩六张"),
  ("rem7", "剩七张"),
  ("rem8", "剩八张"),
  ("rem9", "剩九张"),
  ("rem10", "剩十张"),
  ("firstOut", "头游"),
  ("doubleWin", "双上"),
]

func pickVoice() -> AVSpeechSynthesisVoice? {
  if let premium = AVSpeechSynthesisVoice(identifier: "com.apple.voice.premium.zh-CN.Han") {
    return premium
  }
  let all = AVSpeechSynthesisVoice.speechVoices()
  if let han = all.first(where: { $0.language.hasPrefix("zh-CN") && $0.name.localizedCaseInsensitiveContains("Han") }) {
    return han
  }
  if let binbin = all.first(where: { $0.language.hasPrefix("zh-CN") && $0.name.localizedCaseInsensitiveContains("Binbin") }) {
    return binbin
  }
  return AVSpeechSynthesisVoice(language: "zh-CN")
}

func extractMonoFloatSamples(from buffer: AVAudioPCMBuffer) -> [Float] {
  let count = Int(buffer.frameLength)
  guard count > 0 else { return [] }
  if let floatData = buffer.floatChannelData {
    return Array(UnsafeBufferPointer(start: floatData[0], count: count))
  }
  if let int16Data = buffer.int16ChannelData {
    let ch0 = int16Data[0]
    return (0..<count).map { Float(ch0[$0]) / 32768.0 }
  }
  if let int32Data = buffer.int32ChannelData {
    let ch0 = int32Data[0]
    return (0..<count).map { Float(ch0[$0]) / 2147483648.0 }
  }
  return []
}

func synthesizeClip(synth: AVSpeechSynthesizer, text: String, voice: AVSpeechSynthesisVoice) -> (samples: [Float], sampleRate: Double)? {
  let utt = AVSpeechUtterance(string: text)
  utt.voice = voice
  utt.rate = 0.55
  utt.pitchMultiplier = 1.02
  utt.volume = 1.0

  var collected: [Float] = []
  var rate: Double = 22050
  var finished = false

  synth.write(utt) { buf in
    guard !finished else { return }
    guard let pcm = buf as? AVAudioPCMBuffer, pcm.frameLength > 0 else {
      finished = true
      return
    }
    rate = pcm.format.sampleRate
    collected.append(contentsOf: extractMonoFloatSamples(from: pcm))
  }

  let deadline = Date(timeIntervalSinceNow: 15)
  while !finished && Date() < deadline {
    RunLoop.current.run(mode: .default, before: Date(timeIntervalSinceNow: 0.02))
  }
  return collected.isEmpty ? nil : (collected, rate)
}

func trimAndNormalize(_ raw: [Float], sampleRate: Double) -> [Float] {
  guard !raw.isEmpty else { return [] }
  let peak = raw.reduce(Float(0)) { max($0, abs($1)) }
  guard peak > 1e-5 else { return [] }

  let scale: Float = 0.841 / peak
  let scaled = raw.map { max(-1.0, min(1.0, $0 * scale)) }
  let threshold: Float = 0.01
  guard let firstIdx = scaled.firstIndex(where: { abs($0) >= threshold }),
        let lastIdx = scaled.lastIndex(where: { abs($0) >= threshold }) else {
    return []
  }

  let prePad = Int(sampleRate * 0.012)
  let postPad = Int(sampleRate * 0.020)
  let start = max(0, firstIdx - prePad)
  let end = min(scaled.count - 1, lastIdx + postPad)
  var sliced = Array(scaled[start...end])

  let fadeLen = min(Int(sampleRate * 0.005), sliced.count / 4)
  if fadeLen > 0 {
    for i in 0..<fadeLen {
      let factor = Float(i) / Float(fadeLen)
      sliced[i] *= factor
      sliced[sliced.count - 1 - i] *= factor
    }
  }
  return sliced
}

func writeMono16BitWav(samples: [Float], sampleRate: Int, to url: URL) throws {
  let numChannels: UInt16 = 1
  let bitsPerSample: UInt16 = 16
  let byteRate = UInt32(sampleRate) * UInt32(numChannels) * UInt32(bitsPerSample / 8)
  let blockAlign = numChannels * (bitsPerSample / 8)
  let dataSize = UInt32(samples.count * 2)
  let riffSize = UInt32(36) + dataSize

  var data = Data(capacity: Int(44 + dataSize))
  func appendASCII(_ s: String) { data.append(contentsOf: s.utf8) }
  func appendLE32(_ v: UInt32) { var le = v.littleEndian; data.append(Data(bytes: &le, count: 4)) }
  func appendLE16(_ v: UInt16) { var le = v.littleEndian; data.append(Data(bytes: &le, count: 2)) }

  appendASCII("RIFF")
  appendLE32(riffSize)
  appendASCII("WAVE")
  appendASCII("fmt ")
  appendLE32(16)
  appendLE16(1)
  appendLE16(numChannels)
  appendLE32(UInt32(sampleRate))
  appendLE32(byteRate)
  appendLE16(blockAlign)
  appendLE16(bitsPerSample)
  appendASCII("data")
  appendLE32(dataSize)

  for s in samples {
    let clamped = max(-1.0, min(1.0, s))
    var intSample = Int16((clamped * 32767.0).rounded()).littleEndian
    data.append(Data(bytes: &intSample, count: 2))
  }
  try data.write(to: url)
}

guard let voice = pickVoice() else {
  fputs("No zh-CN voice found\n", stderr)
  exit(1)
}
print("Voice: \(voice.name) (\(voice.identifier))")

let cwd = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let voicesDir = cwd.appendingPathComponent("public/voices", isDirectory: true)
try FileManager.default.createDirectory(at: voicesDir, withIntermediateDirectories: true)

var sampleRate: Double = 22050
var combined: [Float] = []
var clips: [String: [Double]] = [:]

let synth = AVSpeechSynthesizer()

for (idx, item) in entries.enumerated() {
  let (key, text) = item
  guard let raw = synthesizeClip(synth: synth, text: text, voice: voice) else {
    fputs("Failed: \(key) (\(text))\n", stderr)
    exit(1)
  }
  if idx == 0 {
    sampleRate = raw.sampleRate
    combined = Array(repeating: 0, count: Int(sampleRate * 0.10))
  }
  let trimmed = trimAndNormalize(raw.samples, sampleRate: sampleRate)
  guard !trimmed.isEmpty else {
    fputs("Empty trimmed: \(key)\n", stderr)
    exit(1)
  }
  let startSec = Double(combined.count) / sampleRate
  let durSec = Double(trimmed.count) / sampleRate
  clips[key] = [
    (startSec * 10000).rounded() / 10000,
    (durSec * 10000).rounded() / 10000,
  ]
  combined.append(contentsOf: trimmed)
  combined.append(contentsOf: repeatElement(Float(0), count: Int(sampleRate * 0.10)))
}

let tempWav = URL(fileURLWithPath: NSTemporaryDirectory()).appendingPathComponent("gd_voices_\(ProcessInfo.processInfo.processIdentifier).wav")
let outM4a = voicesDir.appendingPathComponent("guandan.m4a")
let outJson = voicesDir.appendingPathComponent("guandan.json")

try writeMono16BitWav(samples: combined, sampleRate: Int(sampleRate), to: tempWav)
defer { try? FileManager.default.removeItem(at: tempWav) }

let proc = Process()
proc.executableURL = URL(fileURLWithPath: "/usr/bin/afconvert")
proc.arguments = ["-f", "m4af", "-d", "aac", "-b", "48000", tempWav.path, outM4a.path]
try proc.run()
proc.waitUntilExit()
guard proc.terminationStatus == 0 else {
  fputs("afconvert failed: \(proc.terminationStatus)\n", stderr)
  exit(1)
}

let meta: [String: Any] = [
  "voice": voice.name,
  "identifier": voice.identifier,
  "sampleRate": Int(sampleRate),
  "pronunciationVersion": 2,
  "clips": clips,
]
let jsonData = try JSONSerialization.data(withJSONObject: meta, options: [.prettyPrinted, .sortedKeys])
try jsonData.write(to: outJson)

let m4aSize = (try? FileManager.default.attributesOfItem(atPath: outM4a.path)[.size] as? NSNumber)?.intValue ?? 0
print("OK: \(outM4a.path) (\(m4aSize) bytes), \(clips.count) clips")
