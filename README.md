# Caption Access Studio

Review subtitle files for reading and timing problems before sharing a video with viewers who rely on captions.

1. Download or clone the repository and keep the HTML, CSS, and three browser JavaScript files in the same folder. Open **index.html** in a modern browser. No account, server, network access, or dependencies needed.
2. Open a UTF-8 `.srt` or `.vtt` file, paste caption text, or load the practice file. Select **Analyze captions** to see issues with original line numbers.
3. Edit the input and analyze again if needed. To fix an overall sync offset, type a whole number of milliseconds and **Preview shift**, then **Download reviewed copy**. The original is not modified.

**Example:** If a video's captions all appear one and a half seconds early, enter `1500` to move them later. Check alignment near both the beginning and end of the media. A single offset cannot fix drift.

## Review a video and edit a cue

Open a local media file in **Rehearse and edit individual cues**. Formats and codecs depend on your browser. Pick a cue from the list or select **Review cue** on a finding, then choose **Seek to cue**. The current-caption panel shows the text active at the playhead. It is a separate reference panel, not a styling or caption placement simulation. Playback and seek do not alter captions.

To revise a cue, edit its start, end, or text, then choose **Apply cue edit**. Edits are checked by the same parser as imported files. Undo the latest edit if needed. Use a timeline offset of `0` (the default) to export your reviewed captions without a global shift. Reloading, loading another file, or typing in the raw editor clears cue undo history. The tool will not reposition WebVTT cues on tracks with stream timestamp maps, nor individual cues containing inline timestamps.

Use the **Readability**, **Timeline**, and **Syntax** filters to focus your review. **Download audit JSON** includes all issue codes and line numbers without including your caption text or media. Use the synthetic samples in `examples/` or select **Load practice file**.

## What it checks

- Syntax errors, empty captions, out-of-order cues, overlapping intervals and long gaps between covered sections.
- Reading speed, long lines, cues with more than two lines, and short display times. Thresholds are fixed review heuristics, not an accessibility guarantee. Cues can overlap on purpose and a gap can reflect silence.
- Shift preview refuses unsupported or invalid inputs rather than exporting a partial fix. It maintains existing cue text, IDs, simple timing settings and metadata; timestamps are normalized when shifted. Input and exported line endings are LF and the UTF-8 BOM is removed.
- UTF-8 only, up to 2 MiB of uploaded bytes or two million pasted UTF-16 code units, and up to 20,000 cues. The results panel shows up to 120 findings. Intended for standalone SRT and WebVTT; not a full schema validator. Legacy SRT positional suffixes and shift of WebVTT with stream timestamp maps or inline time tags are rejected. Subtitle files and their content are not stored or transmitted by the app.

**Human review remains essential:** check names, speaker changes, meaningful sounds, timings against the actual video, caption coverage of all dialogue, language and placement over important visuals. This tool does not inspect the media, transcribe speech or certify compliance.

## Run the checks

```sh
node --test caption-core.test.cjs editor-core.test.cjs
node browser-smoke.cjs "/path/to/edge-or-chrome"
```

The browser test runs an isolated headless Chromium window using a temporary copy of the actual file entry point and synthetic captions and audio. It verifies a real seek and playback, issue filters, edit/undo, malformed input, narrow layout, and reads the resulting downloaded files from an isolated temporary download directory.

[MIT License](LICENSE)
