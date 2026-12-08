# Tri-Core Multi-Language Compiler (C, C++, Java)

**Tri-Core** is an educational multi-language compiler and interactive web IDE built from scratch using classic **Compiler Construction** principles—without wrapping external compilers (`gcc`, `g++`, or `javac`).

The browser workbench presents a notebook-style page with addable code cells. Each cell runs independently and keeps its output directly below its editor; add more cells with **Add code cell**. Each cell should contain a complete program with a `main` entry point. Sign-in is required before opening the compiler. Notebook source, project metadata, and the latest compiler results are saved to the signed-in user's Supabase account; Row Level Security isolates each user's notebooks. The browser keeps a local recovery cache, and older browser drafts are imported after sign-in. Programs request stdin in their own output cell when needed. Each cell’s compiler artifacts are available in its collapsed **Compiler details** disclosure, beside that cell’s execution statistics.

## Compiler Architecture (6 Phases)

1. **Lexical Analysis** (`backend/compiler/phases/lexer.l`) — Flex-based native scanner producing the same token records (`KEYWORD`, `IDENTIFIER`, `NUMBER`, `STRING`, `CHAR`, `OPERATOR`, `SEPARATOR`, `PREPROCESSOR`) and source locations as the compatibility implementation.
2. **Syntax Analysis** (`backend/compiler/compatibility_phases/parser.py`) — Recursive-descent compatibility parser building a unified Abstract Syntax Tree (`AST`) for C, C++, and Java subsets.
3. **Semantic Analysis** (`backend/compiler/compatibility_phases/semantic.py`, `backend/compiler/compatibility_phases/symbol_table.py`) — Scoped Symbol Table (`global`, `class`, `function`, `block`, `for`) and type/semantic checker (undeclared symbols, redeclarations, return types, loop `break`/`continue` checks, argument count/type checks).
4. **Intermediate Code Generation** (`backend/compiler/ir_generator.py`) — Lowers the AST to **Three-Address Code (TAC)** with scope-safe variable renaming.
5. **Code Optimization** (`backend/compiler/optimizer.py`) — Performs Constant Folding, Constant Propagation, Algebraic Simplification (`x + 0`, `x * 1`, `x * 0`), and Dead Code Elimination (DCE).
6. **Target Code Generation & VM** (`backend/compiler/compatibility_phases/codegen.py`, `backend/compiler/vm.py`) — Translates optimized TAC into **Tri-Core Stack VM Assembly** and executes it on a custom Stack-Based Virtual Machine with call frames, recursion, global variables and arrays, short-circuit logic, and `stdin`/`stdout`.

### Core Compiler Files (`backend/compiler/phases/`)

The compiler's native phase sources live in `backend/compiler/phases/`. Phase 1 (`lexer.l`) is compiled and used by the live pipeline. The parser, AST, symbol table, semantic analysis, and target code generation are being ported incrementally; until each phase passes compatibility tests, those phases continue to use their Python implementations:

- `lexer.l` and `lexer_driver.c` — native Flex scanner and its token-record bridge.
- `parser.y`, `ast.h`/`ast.c`, `symtab.h`/`symtab.c`, `semantic.h`/`semantic.c`, and `tac.h`/`tac.c` — native phase sources, with remaining implementation work tracked in those files.
- `compatibility_phases/*.py` — compatibility implementations for phases not yet ported.

The coordinating pipeline and the later IR optimization and VM stages remain in `backend/compiler/`. The native lexer is built on demand using Flex and GCC (or compatible tools) and cached in the system temporary directory.

## Run Locally (Windows)

```powershell
cd G:\Tri-core
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r backend\requirements.txt
# Install Flex (win_flex), Bison (win_bison), and GCC, and make them available on PATH.
$env:SUPABASE_URL = "https://YOUR_PROJECT_ID.supabase.co"
$env:SUPABASE_ANON_KEY = "YOUR_SUPABASE_PUBLISHABLE_KEY"
python -m uvicorn main:app --app-dir backend --reload --port 8000
```

Before starting the app, configure the Supabase project as described below and run `supabase/schema.sql` in its SQL Editor. The public URL/key in `frontend/supabase-config.js` must reference the same project. Open **http://127.0.0.1:8000**; the dashboard opens first. The workbench is also available at **http://127.0.0.1:8000/index.html**, but requires a valid session.

## Supabase Authentication and Notebook Storage

1. In Supabase **Authentication → Providers**, enable Google and add the OAuth Client ID/secret from Google Cloud. In Google Cloud, register the Supabase Auth callback URL shown by the provider settings.
2. Set the Supabase **Site URL** to the production app URL and add the exact local, production, custom-domain, and approved preview URLs to **Redirect URLs**. Do not allow arbitrary redirects.
3. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL Editor. It creates the `notebooks` table with Row Level Security policies limiting each authenticated user to their own rows.
4. Set `SUPABASE_URL` and `SUPABASE_ANON_KEY` as backend environment variables. The anon/publishable key is intended for public client use; **never use a service-role key** in the frontend or these variables.
5. Keep `frontend/supabase-config.js` synchronized with the same project URL and publishable key. This file only contains public browser configuration.

The API validates bearer tokens against Supabase before serving compiler, examples, or project-download endpoints. Missing backend auth configuration fails closed. `/api/health` remains public for deployment health checks.

## Deploy to Vercel

Import the repository into Vercel with the repository root as the project root. The included [`vercel.json`](vercel.json) builds the static frontend and routes `/api/*` to the FastAPI function in [`api/index.py`](api/index.py). Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` in Vercel Project Settings → Environment Variables, run the Supabase SQL setup above, and deploy. Vercel's Python function uses the compatibility lexer when Flex/GCC are unavailable; the compiler's parser, optimizer, VM, API contracts, and output format are unchanged. Function duration is bounded by the Vercel plan and the configured 60-second maximum.

For container hosts, the existing Docker deployment remains supported. Docker continues to install Flex, Bison, and GCC and uses the native lexer when available. Set the same two Supabase environment variables on the container service.

## Run Tests

```powershell
python -m unittest discover -s G:\Tri-core\tests -v
```

## Deploy with Docker

Because FastAPI serves both the `/api/compile` backend and the `frontend/` static IDE on a single port, you can deploy this repository directly to **Render**, **Railway**, **Fly.io**, or any Docker host using the included `Dockerfile`:

```bash
docker build -t tricore-compiler .
docker run -p 8000:8000 tricore-compiler
```
