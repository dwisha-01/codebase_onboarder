import { builtinModules } from 'node:module';

/** Node.js built-in modules (without the "node:" prefix). */
export const NODE_BUILTINS = new Set(builtinModules.map((name) => name.replace(/^node:/, '')));

/** Top-level Python standard library modules (CPython 3.12 sys.stdlib_module_names, abridged of private ones). */
export const PYTHON_STDLIB = new Set(
  `__future__ abc aifc argparse array ast asynchat asyncio asyncore atexit audioop base64 bdb binascii bisect
  builtins bz2 calendar cgi cgitb chunk cmath cmd code codecs codeop collections colorsys compileall concurrent
  configparser contextlib contextvars copy copyreg cProfile crypt csv ctypes curses dataclasses datetime dbm
  decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch
  fractions ftplib functools gc getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib
  imaplib imghdr importlib inspect io ipaddress itertools json keyword lib2to3 linecache locale logging lzma
  mailbox mailcap marshal math mimetypes mmap modulefinder msilib msvcrt multiprocessing netrc nis nntplib
  numbers operator optparse os ossaudiodev pathlib pdb pickle pickletools pipes pkgutil platform plistlib poplib
  posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc queue quopri random re readline reprlib
  resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtplib sndhdr socket
  socketserver spwd sqlite3 ssl stat statistics string stringprep struct subprocess sunau symtable sys sysconfig
  syslog tabnanny tarfile telnetlib tempfile termios textwrap threading time timeit tkinter token tokenize tomllib
  trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uu uuid venv
  warnings wave weakref webbrowser winreg winsound wsgiref xdrlib xml xmlrpc zipapp zipfile zipimport zlib zoneinfo
  ntpath nturl2path opcode genericpath sre_compile sre_constants sre_parse _thread`.split(/\s+/),
);

/** Import names whose distribution (PyPI) name differs. */
export const PYTHON_IMPORT_TO_DISTRIBUTION: Record<string, string> = {
  yaml: 'pyyaml',
  cv2: 'opencv-python',
  pil: 'pillow',
  sklearn: 'scikit-learn',
  bs4: 'beautifulsoup4',
  dateutil: 'python-dateutil',
  dotenv: 'python-dotenv',
  jwt: 'pyjwt',
  attr: 'attrs',
  crypto: 'pycryptodome',
  serial: 'pyserial',
  magic: 'python-magic',
  docx: 'python-docx',
  git: 'gitpython',
  mysqldb: 'mysqlclient',
  jose: 'python-jose',
  multipart: 'python-multipart',
  google: 'google-api-python-client',
  pkg_resources: 'setuptools',
  telegram: 'python-telegram-bot',
  slugify: 'python-slugify',
  rest_framework: 'djangorestframework',
  corsheaders: 'django-cors-headers',
  usb: 'pyusb',
  zmq: 'pyzmq',
  fitz: 'pymupdf',
};

export function normalizePythonDistribution(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

export const JAVA_STDLIB_PREFIXES = [
  'java.',
  'javax.',
  'jdk.',
  'sun.',
  'com.sun.',
  'org.w3c.dom',
  'org.xml.sax',
  'org.ietf.jgss',
];

export const RUST_STDLIB = new Set(['std', 'core', 'alloc', 'proc_macro', 'test']);

export const C_STDLIB_HEADERS = new Set(
  `assert.h complex.h ctype.h errno.h fenv.h float.h inttypes.h iso646.h limits.h locale.h math.h setjmp.h signal.h
  stdalign.h stdarg.h stdatomic.h stdbool.h stddef.h stdint.h stdio.h stdlib.h stdnoreturn.h string.h tgmath.h
  threads.h time.h uchar.h wchar.h wctype.h unistd.h pthread.h algorithm any array atomic bitset chrono codecvt
  complex condition_variable deque exception filesystem forward_list fstream functional future initializer_list
  iomanip ios iosfwd iostream istream iterator limits list locale map memory mutex new numeric optional ostream
  queue random ratio regex set shared_mutex span sstream stack stdexcept streambuf string string_view system_error
  thread tuple type_traits typeindex typeinfo unordered_map unordered_set utility valarray variant vector cassert
  cctype cerrno cfloat climits cmath cstdarg cstddef cstdint cstdio cstdlib cstring ctime format ranges concepts
  numbers bit compare coroutine source_location`.split(/\s+/),
);
