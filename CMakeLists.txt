cmake_minimum_required(VERSION 3.20)
project(tinyhttp VERSION 0.1.0 LANGUAGES C)

# ---- Language standard: strict C17, no GNU extensions -----------------------
set(CMAKE_C_STANDARD 17)
set(CMAKE_C_STANDARD_REQUIRED ON)
set(CMAKE_C_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON) # for clang-tidy and editors (clangd)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Debug CACHE STRING "Build type" FORCE)
endif()

# ---- Options ----------------------------------------------------------------
option(TINYHTTP_SANITIZE "Build with AddressSanitizer + UndefinedBehaviorSanitizer" OFF)
option(TINYHTTP_WERROR "Treat compiler warnings as errors" OFF)
option(TINYHTTP_CLANG_TIDY "Run clang-tidy on every file while building" OFF)

if(TINYHTTP_CLANG_TIDY)
  find_program(CLANG_TIDY_EXE
    NAMES clang-tidy clang-tidy-mp-19 clang-tidy-mp-20
    HINTS /opt/homebrew/opt/llvm/bin /usr/local/opt/llvm/bin)
  if(CLANG_TIDY_EXE)
    set(CMAKE_C_CLANG_TIDY ${CLANG_TIDY_EXE})
  else()
    message(WARNING "TINYHTTP_CLANG_TIDY is ON but clang-tidy was not found")
  endif()
endif()

# ---- Shared flags (an INTERFACE target: anything linking it inherits these) --
add_library(tinyhttp_flags INTERFACE)
target_compile_definitions(tinyhttp_flags INTERFACE _POSIX_C_SOURCE=200809L)
target_compile_options(tinyhttp_flags INTERFACE
  -Wall -Wextra -Wpedantic
  -Wshadow -Wconversion -Wsign-conversion
  -Wformat=2 -Wstrict-prototypes -Wmissing-prototypes
  -Wcast-qual -Wnull-dereference -Wvla
  $<$<BOOL:${TINYHTTP_WERROR}>:-Werror>)

if(TINYHTTP_SANITIZE)
  target_compile_options(tinyhttp_flags INTERFACE
    -fsanitize=address,undefined -fno-sanitize-recover=undefined -fno-omit-frame-pointer)
  target_link_options(tinyhttp_flags INTERFACE -fsanitize=address,undefined)
endif()

# ---- Core library (everything except main, so tests can link it) ------------
add_library(tinyhttp_core STATIC
  src/http_request.c
  src/http_response.c
  src/static_files.c
  src/router.c
  src/server.c)

# for also including the header files in the src directory
target_include_directories(tinyhttp_core PUBLIC src)
target_link_libraries(tinyhttp_core PUBLIC tinyhttp_flags)

# ---- Server executable ------------------------------------------------------
add_executable(tinyhttp src/main.c)
target_link_libraries(tinyhttp PRIVATE tinyhttp_core)

# ---- Tests (run with: ctest --test-dir build) --------------------------------
# enable_testing()
# foreach(test_name IN ITEMS test_http_request test_static_files)
#   add_executable(${test_name} tests/${test_name}.c)
#   target_link_libraries(${test_name} PRIVATE tinyhttp_core)
#   target_compile_definitions(${test_name} PRIVATE
#     TINYHTTP_TEST_ROOT="${CMAKE_CURRENT_SOURCE_DIR}/public")
#   add_test(NAME ${test_name} COMMAND ${test_name})
# endforeach()
