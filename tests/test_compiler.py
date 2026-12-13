"""Automated test suite for the Tri-Core multi-language compiler."""

import sys
import unittest
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from compiler.pipeline import compile_and_run
from compiler.native_lexer import tokenize as native_tokenize
from compiler.compatibility_phases.lexer import tokenize as reference_tokenize
from compiler.errors import CompilerException
from main import ProjectDownloadRequest, ProjectFile, build_project_archive


class TestTriCoreCompiler(unittest.TestCase):
    def test_native_lexer_matches_reference_tokens(self):
        cases = {
            "c": '#include <stdio.h>\nint main() { /* comment */ char c = \'x\'; printf("hi\\n", 0x2a); return 1.25; }',
            "cpp": 'using namespace std; int main() { string s = "snowman ☃"; cout << s << endl; }',
            "java": 'public class Main { public static void main() { boolean ok = true; // note\nSystem.out.println(ok); } }',
        }
        for language, source in cases.items():
            with self.subTest(language=language):
                self.assertEqual(native_tokenize(source, language), reference_tokenize(source, language))

    def test_native_lexer_matches_reference_diagnostic(self):
        source = "int main() {\n  @\n}"
        with self.assertRaises(CompilerException) as reference_error:
            reference_tokenize(source, "c")
        with self.assertRaises(CompilerException) as native_error:
            native_tokenize(source, "c")
        self.assertEqual(native_error.exception.diagnostic, reference_error.exception.diagnostic)

    def test_project_archive_uses_phase_oriented_structure(self):
        request = ProjectDownloadRequest(
            language="c",
            project_name="compiler-project",
            files=[
                ProjectFile(name="main.c", source="int main() { return 0; }"),
            ],
        )
        archive_bytes, archive_name = build_project_archive(request)
        self.assertEqual(archive_name, "compiler-project.zip")
        with ZipFile(BytesIO(archive_bytes)) as archive:
            self.assertEqual(
                archive.namelist(),
                [
                    "compiler-project/Makefile",
                    "compiler-project/src/main.c",
                    "compiler-project/src/lexer/lexer.l",
                    "compiler-project/src/parser/parser.y",
                    "compiler-project/src/ast/ast.h",
                    "compiler-project/src/ast/ast.c",
                    "compiler-project/src/symbol_table/symtab.h",
                    "compiler-project/src/symbol_table/symtab.c",
                    "compiler-project/src/semantic/semantic.h",
                    "compiler-project/src/semantic/semantic.c",
                    "compiler-project/src/codegen/tac.h",
                    "compiler-project/src/codegen/tac.c",
                    "compiler-project/tests/valid1.mc",
                ],
            )
            self.assertEqual(
                archive.read("compiler-project/tests/valid1.mc").decode(),
                "int main() { return 0; }",
            )
            self.assertIn("gcc", archive.read("compiler-project/Makefile").decode())

    def test_project_archive_preserves_multiple_cells_as_test_files(self):
        request = ProjectDownloadRequest(
            language="cpp",
            project_name="phase-demo",
            files=[
                ProjectFile(name="first.cpp", source="first test"),
                ProjectFile(name="second.cpp", source="second test"),
            ],
        )
        archive_bytes, _ = build_project_archive(request)
        with ZipFile(BytesIO(archive_bytes)) as archive:
            self.assertEqual(archive.read("phase-demo/tests/valid1.mc").decode(), "first test")
            self.assertEqual(archive.read("phase-demo/tests/valid2.mc").decode(), "second test")

    def test_c_fibonacci_recursion(self):
        code = """
        #include <stdio.h>
        int fib(int n) {
            if (n <= 1) return n;
            return fib(n - 1) + fib(n - 2);
        }
        int main() {
            for (int i = 0; i < 7; i++) {
                printf("%d ", fib(i));
            }
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"].strip(), "0 1 1 2 3 5 8")

    def test_c_arrays_and_scanf(self):
        code = """
        #include <stdio.h>
        int main() {
            int x = 0;
            scanf("%d", &x);
            int arr[3] = {10, 20, 30};
            printf("%d", arr[1] + x);
            return 0;
        }
        """
        res = compile_and_run(code, "c", stdin="5")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "25")

    def test_c_char_array_scanf_and_strcmp(self):
        code = """
        #include <stdio.h>
        #include <string.h>

        int main() {
            printf("What is the capital of Bangladesh: ");
            char answer[50];

            if (scanf("%49s", answer) != 1) {
                return 1;
            }

            if (strcmp(answer, "Dhaka") == 0 || strcmp(answer, "dhaka") == 0) {
                printf("Yey!! you got the answer!!\\n");
            } else {
                printf("Not quite! Try again.\\n");
            }

            return 0;
        }
        """
        correct = compile_and_run(code, "c", stdin="Dhaka")
        self.assertTrue(correct["success"], correct["errors"])
        self.assertEqual(
            correct["output"],
            "What is the capital of Bangladesh: Yey!! you got the answer!!\n",
        )

        incorrect = compile_and_run(code, "c", stdin="Chittagong")
        self.assertTrue(incorrect["success"], incorrect["errors"])
        self.assertEqual(
            incorrect["output"],
            "What is the capital of Bangladesh: Not quite! Try again.\n",
        )

    def test_cpp_factorial_and_cout(self):
        code = """
        #include <iostream>
        using namespace std;
        int fact(int n) {
            if (n <= 1) return 1;
            return n * fact(n - 1);
        }
        int main() {
            cout << "5! = " << fact(5) << endl;
            return 0;
        }
        """
        res = compile_and_run(code, "cpp")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "5! = 120\n")

    def test_cpp_string_input_and_comparison(self):
        code = """
        #include <iostream>
        #include <string>
        using namespace std;

        int main() {
            string answer;
            cout << "What is the capital of Bangladesh: ";
            cin >> answer;
            if (answer == "Dhaka" || answer == "dhaka") {
                cout << "Correct!" << endl;
            } else {
                cout << "Try again." << endl;
            }
            return 0;
        }
        """
        correct = compile_and_run(code, "cpp", stdin="dhaka")
        self.assertTrue(correct["success"], correct["errors"])
        self.assertEqual(correct["output"], "What is the capital of Bangladesh: Correct!\n")

        incorrect = compile_and_run(code, "cpp", stdin="Chittagong")
        self.assertTrue(incorrect["success"], incorrect["errors"])
        self.assertEqual(incorrect["output"], "What is the capital of Bangladesh: Try again.\n")

    def test_java_scanner_string_comparison(self):
        code = """
        import java.util.Scanner;
        public class Main {
            public static void main(String[] args) {
                Scanner sc = new Scanner(System.in);
                System.out.print("What is the capital of Bangladesh: ");
                String answer = sc.next();
                if (answer.equalsIgnoreCase("Dhaka")) {
                    System.out.println("Correct!");
                } else {
                    System.out.println("Try again.");
                }
            }
        }
        """
        correct = compile_and_run(code, "java", stdin="dhaka")
        self.assertTrue(correct["success"], correct["errors"])
        self.assertEqual(correct["output"], "What is the capital of Bangladesh: Correct!\n")

        incorrect = compile_and_run(code, "java", stdin="Chittagong")
        self.assertTrue(incorrect["success"], incorrect["errors"])
        self.assertEqual(incorrect["output"], "What is the capital of Bangladesh: Try again.\n")

    def test_java_class_loop_and_arrays(self):
        code = """
        public class Main {
            public static void main(String[] args) {
                int[] nums = {3, 9, 2, 7};
                int max = nums[0];
                for (int i = 1; i < 4; i++) {
                    if (nums[i] > max) {
                        max = nums[i];
                    }
                }
                System.out.println("Max=" + max);
            }
        }
        """
        res = compile_and_run(code, "java")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "Max=9\n")

    def test_optimizer_constant_folding_and_dce(self):
        code = """
        int main() {
            int a = (2 + 3) * 4;
            int b = a + 0;
            printf("%d", b);
            return 0;
        }
        """
        res = compile_and_run(code, "c", optimize=True)
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "20")
        self.assertEqual(set(res["phase_status"].values()), {"completed"})
        stats = res["optimization_stats"]
        self.assertGreater(stats["constants_folded"], 0)
        self.assertLess(stats["after_count"], stats["before_count"])

    def test_lexer_error(self):
        res = compile_and_run("int main() { int x = @; }", "c")
        self.assertFalse(res["success"])
        self.assertEqual(res["phase_failed"], "lexer")
        self.assertEqual(res["phase_status"]["lexical"], "failed")
        self.assertEqual(res["phase_status"]["syntax"], "not-run")

    def test_parser_error(self):
        res = compile_and_run("int main() { int x = 5 }", "c")
        self.assertFalse(res["success"])
        self.assertEqual(res["phase_failed"], "parser")
        self.assertEqual(res["phase_status"]["lexical"], "completed")
        self.assertEqual(res["phase_status"]["syntax"], "failed")
        self.assertEqual(res["phase_status"]["semantic"], "not-run")

    def test_semantic_undeclared_variable(self):
        res = compile_and_run("int main() { return y; }", "c")
        self.assertFalse(res["success"])
        self.assertEqual(res["phase_failed"], "semantic")
        self.assertEqual(res["phase_status"]["syntax"], "completed")
        self.assertEqual(res["phase_status"]["semantic"], "failed")

    def test_semantic_break_outside_loop(self):
        res = compile_and_run("int main() { break; return 0; }", "c")
        self.assertFalse(res["success"])
        self.assertEqual(res["phase_failed"], "semantic")

    def test_cpp_cin_input(self):
        code = """
        #include <iostream>
        using namespace std;
        int main() {
            int a = 0, b = 0;
            cin >> a >> b;
            cout << a * b << endl;
            return 0;
        }
        """
        res = compile_and_run(code, "cpp", stdin="6 7")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "42\n")

    def test_java_scanner_input(self):
        code = """
        import java.util.Scanner;
        public class Main {
            public static void main(String[] args) {
                Scanner sc = new Scanner(System.in);
                int a = sc.nextInt();
                int b = sc.nextInt();
                System.out.println("Sum=" + (a + b));
            }
        }
        """
        res = compile_and_run(code, "java", stdin="12 8")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "Sum=20\n")

    def test_needs_input_prompt_flag(self):
        code = """
        #include <stdio.h>
        int main() {
            int n = 0;
            printf("Enter n: ");
            scanf("%d", &n);
            return 0;
        }
        """
        res = compile_and_run(code, "c", stdin="")
        self.assertFalse(res["success"])
        self.assertTrue(res.get("needs_input"))
        self.assertEqual(res["output"], "Enter n: ")

    def test_logical_operators_short_circuit(self):
        code = """
        int main() {
            if (0 && (1 / 0)) printf("bad");
            if (1 || (1 / 0)) printf("ok");
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "ok")

    def test_void_function_call_as_statement(self):
        code = """
        void greet() { printf("hello"); }
        int main() {
            greet();
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "hello")

    def test_integer_division_and_remainder_truncate_toward_zero(self):
        code = """
        int main() {
            printf("%d %d %d", -5 / 2, -5 % 2, 9007199254740993 / 3);
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "-2 -1 3002399751580331")

    def test_unicode_string_literal_is_preserved(self):
        res = compile_and_run('int main() { printf("café ✓"); return 0; }', "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "café ✓")

    def test_global_variables_and_arrays_initialize_before_main(self):
        code = """
        int answer = 40;
        int values[2] = {2, 3};
        int main() {
            answer += values[1];
            printf("%d %d", answer, values[0]);
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "43 2")

    def test_global_initializer_can_call_function(self):
        code = """
        int initial_value() { return 42; }
        int answer = initial_value();
        int main() {
            printf("%d", answer);
            return 0;
        }
        """
        res = compile_and_run(code, "c")
        self.assertTrue(res["success"], res["errors"])
        self.assertEqual(res["output"], "42")


if __name__ == "__main__":
    unittest.main()
