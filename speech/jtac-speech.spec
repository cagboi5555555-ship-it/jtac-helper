# PyInstaller: python -m PyInstaller speech/jtac-speech.spec --distpath speech/dist --workpath speech/build
from PyInstaller.utils.hooks import collect_data_files, collect_dynamic_libs

a = Analysis(['listen.py'], pathex=[],
             binaries=collect_dynamic_libs('ctranslate2') + collect_dynamic_libs('pyaudiowpatch'),
             datas=collect_data_files('faster_whisper'),
             hiddenimports=['pyaudiowpatch', 'pynput.mouse._win32', 'pynput.keyboard._win32', 'pynput._util.win32'],
             excludes=['nvidia', 'onnxruntime', 'torch', 'tkinter', 'matplotlib', 'PyInstaller'])
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name='jtac-speech', console=True, upx=False)
coll = COLLECT(exe, a.binaries, a.datas, name='jtac-speech', upx=False)
