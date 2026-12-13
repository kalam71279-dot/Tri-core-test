"""Full 6-phase Compilation & Execution Pipeline for Tri-Core."""

from typing import Any, Dict
from .errors import CompilerException
from .native_lexer import tokenize
from .compatibility_phases.parser import Parser
from .compatibility_phases.semantic import SemanticAnalyzer
from .ir_generator import IRGenerator
from .optimizer import TACOptimizer
from .compatibility_phases.codegen import CodeGenerator
from .vm import VirtualMachine


def compile_and_run(
    source_code: str,
    language: str = "c",
    optimize: bool = True,
    stdin: str = "",
) -> Dict[str, Any]:
    """Run all 6 compiler phases + VM execution and return full phase artifacts."""
    result: Dict[str, Any] = {
        "success": False,
        "language": language.lower(),
        "phase_failed": None,
        "phase_status": {
            "lexical": "not-run",
            "syntax": "not-run",
            "semantic": "not-run",
            "ir": "not-run",
            "optimize": "not-run",
            "codegen": "not-run",
        },
        "errors": [],
        "tokens": [],
        "ast": None,
        "symbol_table": [],
        "ir_unoptimized": [],
        "ir_optimized": [],
        "optimization_stats": {},
        "assembly": [],
        "output": "",
        "execution_stats": {},
    }

    active_phase = None
    try:
        # Phase 1: Lexical Analysis
        active_phase = "lexical"
        result["phase_status"][active_phase] = "running"
        tokens = tokenize(source_code, language)
        result["tokens"] = [t for t in tokens if t["type"] != "EOF"]
        result["phase_status"][active_phase] = "completed"

        # Phase 2: Syntax Analysis (Parser -> AST)
        active_phase = "syntax"
        result["phase_status"][active_phase] = "running"
        parser = Parser(tokens, language)
        ast_root = parser.parse()
        result["ast"] = ast_root.to_dict()
        result["phase_status"][active_phase] = "completed"

        # Phase 3: Semantic Analysis & Symbol Table
        active_phase = "semantic"
        result["phase_status"][active_phase] = "running"
        semantic = SemanticAnalyzer(language)
        result["symbol_table"] = semantic.analyze(ast_root)
        result["phase_status"][active_phase] = "completed"

        # Phase 4: Intermediate Code Generation (TAC)
        active_phase = "ir"
        result["phase_status"][active_phase] = "running"
        ir_gen = IRGenerator()
        tac_raw = ir_gen.generate(ast_root)
        result["ir_unoptimized"] = [inst.format() for inst in tac_raw]
        result["phase_status"][active_phase] = "completed"

        # Phase 5: Code Optimization
        active_phase = "optimize"
        result["phase_status"][active_phase] = "running"
        if optimize:
            optimizer = TACOptimizer()
            tac_final, opt_stats = optimizer.optimize(tac_raw)
        else:
            tac_final = tac_raw
            opt_stats = {
                "constants_folded": 0,
                "constants_propagated": 0,
                "algebraic_simplified": 0,
                "dead_code_removed": 0,
                "before_count": len(tac_raw),
                "after_count": len(tac_raw),
            }
        result["ir_optimized"] = [inst.format() for inst in tac_final]
        result["optimization_stats"] = opt_stats
        result["phase_status"][active_phase] = "completed"

        # Phase 6: Target Code Generation (Stack VM Assembly)
        active_phase = "codegen"
        result["phase_status"][active_phase] = "running"
        codegen = CodeGenerator()
        assembly = codegen.generate(tac_final)
        result["assembly"] = codegen.format_assembly(assembly)
        result["phase_status"][active_phase] = "completed"

        # Execution on Tri-Core Virtual Machine
        active_phase = None
        vm = VirtualMachine(assembly, stdin=stdin)
        try:
            vm_res = vm.run()
            result["output"] = vm_res["output"]
            result["execution_stats"] = {
                "instructions_executed": vm_res["instructions_executed"],
                "assembly_size": len(assembly),
            }
            result["success"] = True
        except CompilerException as vm_exc:
            result["output"] = "".join(vm.output)
            if "INPUT_REQUIRED:" in vm_exc.diagnostic.message:
                result["needs_input"] = True
            raise

    except CompilerException as exc:
        result["phase_failed"] = exc.diagnostic.phase
        result["errors"].append(exc.diagnostic.to_dict())
        phase_names = {
            "lexer": "lexical",
            "parser": "syntax",
            "semantic": "semantic",
            "ir": "ir",
            "optimizer": "optimize",
            "codegen": "codegen",
        }
        failed_phase = phase_names.get(exc.diagnostic.phase, active_phase)
        if failed_phase in result["phase_status"]:
            result["phase_status"][failed_phase] = "failed"
    except Exception as exc:
        result["phase_failed"] = "internal"
        if active_phase in result["phase_status"]:
            result["phase_status"][active_phase] = "failed"
        result["errors"].append(
            {
                "phase": "internal",
                "message": str(exc),
                "line": 1,
                "column": 1,
                "severity": "error",
            }
        )

    return result
