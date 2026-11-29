# First: csc /nologo /optimize /platform:x64 /out:bin\capture.exe capture.cs (any Windows has csc in Microsoft.NET\Framework64\v4.0.30319)
# PyInstaller: python -m PyInstaller speech/jtac-speech.spec --distpath speech/dist --workpath speech/build
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs

a = Analysis(['listen.py'], pathex=[],
             binaries=collect_dynamic_libs('ctranslate2') + collect_dynamic_libs('pyaudiowpatch') + [('bin/capture.exe', '.')],
             datas=collect_data_files('faster_whisper'),
             hiddenimports=['pyaudiowpatch'],
             excludes=['nvidia', 'onnxruntime', 'torch', 'tkinter', 'matplotlib', 'pynput', 'PyInstaller'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='jtac-speech', console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name='jtac-speech', upx=False)
