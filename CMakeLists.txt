#
#  Copyright (c) 2020 Christof Ruch. All rights reserved.
#
#  Dual licensed: Distributed under Affero GPL license by default, an MIT license is available for purchase
#

cmake_minimum_required(VERSION 3.14)

# Target a specific MacOS version.
# JUCE 8 refuses to build for anything older than 10.11, so let's try that.
set(CMAKE_OSX_DEPLOYMENT_TARGET "10.11" CACHE STRING "Minimum OS X version to target for deployment")

IF(APPLE)
  option(UNIVERSAL_BINARY "Compile Intel and Apple Silicon universal binaries for macOS" ON)
  if(UNIVERSAL_BINARY)
    message("Universal binaries for Apple are selected, building for Apple M1 and Intel")
    set(CMAKE_OSX_ARCHITECTURES "arm64;x86_64" CACHE STRING "" FORCE)
  endif()

  # If building for arm64 in any form, enforce macOS 11.0+
  string(FIND "${CMAKE_OSX_ARCHITECTURES}" "arm64" _has_arm64)
  if(_has_arm64 GREATER -1)
    # Bump to at least 11.0 if currently lower or unset
    if(NOT DEFINED CMAKE_OSX_DEPLOYMENT_TARGET OR CMAKE_OSX_DEPLOYMENT_TARGET VERSION_LESS "11.0")
      set(CMAKE_OSX_DEPLOYMENT_TARGET "11.0" CACHE STRING "Minimum macOS version (arm64 requires 11.0+)" FORCE)
    endif()
  endif()

  # For old Apple < macOS 10.15 and Linux, do not allow C++ 17 because it won't work. With the newer nlohmann::json, we can specify the C++ version to use
  add_compile_definitions(JSON_HAS_CPP_14)
ENDIF()

project(KnobKraft_Orm)

#set(USE_ASIO true)
option(ASAN "Use Address Sanitization for Debug version (Windows only for now)" OFF)

# Since we also build MacOS, we need C++ 17. Which is not a bad thing.
# Gin requests C++ 20.
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
add_definitions(-D_SILENCE_CXX17_CODECVT_HEADER_DEPRECATION_WARNING)

option(ORM_WEB_EDITOR "Build the experimental Windows WebView2 parameter editor" OFF)
if(ORM_WEB_EDITOR AND NOT WIN32)
    message(FATAL_ERROR "ORM_WEB_EDITOR currently requires Windows and WebView2")
endif()

# Function to parse semver version with optional patch level
function(parse_semver version major minor patch)
    set(version_regex "^([0-9]+)\\.([0-9]+)(\\.([0-9]+))?$")
    if (version MATCHES ${version_regex})
        set(${major} ${CMAKE_MATCH_1} PARENT_SCOPE)
        set(${minor} ${CMAKE_MATCH_2} PARENT_SCOPE)
        if (DEFINED CMAKE_MATCH_4)
            set(${patch} ${CMAKE_MATCH_4} PARENT_SCOPE)
        else()
            set(${patch} 0 PARENT_SCOPE)
        endif()
    else()
        message(FATAL_ERROR "Invalid semver format")
    endif()
endfunction()

# Specify Python version. We use Python 3.8.10 for Windows, because only that way we can still support users with EOL Windows 7 (upgrade now!)
# For other platforms, we are using Python 3.10
if(WIN32)
    # For Windows, specify the exact version to download, as the FetchContent will calculate the download URLs from it
	set(PYTHON_VERSION_TO_DOWNLOAD "3.12.10" CACHE STRING "Specify which version of Python should be used for embedding, including patch level to download")
	parse_semver(${PYTHON_VERSION_TO_DOWNLOAD} PYTHON_EMBEDDED_MAJOR PYTHON_EMBEDDED_MINOR PYTHON_EMBEDDED_PATCH)
	set(PYTHON_VERSION_TO_EMBED "${PYTHON_EMBEDDED_MAJOR}.${PYTHON_EMBEDDED_MINOR}")
	set(PYTHON_VERSION_TO_COPY "${PYTHON_EMBEDDED_MAJOR}${PYTHON_EMBEDDED_MINOR}")  # Note the missing dot
else()
	set(PYTHON_VERSION_TO_EMBED "3.12" CACHE STRING "Specify which version of Python should be used for embedding.")
endif()

# On Windows, we need to download external dependencies
IF (WIN32)
    # Include useful scripts for CMake, and opt in for the new fetch content timestamp behavior
    cmake_policy(SET CMP0135 NEW)
    include(FetchContent REQUIRED)

    FetchContent_Declare(
	  icu URL https://github.com/unicode-org/icu/releases/download/release-78.3/icu4c-78.3-Win64-MSVC2022.zip
	)
	FetchContent_MakeAvailable(icu)

	FetchContent_Declare(
		vcredist
		URL https://aka.ms/vs/16/release/vc_redist.x64.exe
		DOWNLOAD_NO_EXTRACT true
	)
	FetchContent_MakeAvailable(vcredist)
	set(VCREDIST_PATH "${CMAKE_CURRENT_BINARY_DIR}/_deps/vcredist-subbuild/vcredist-populate-prefix/src")

	IF (USE_ASIO)
		add_definitions(-DJUCE_ASIO)
		FetchContent_Declare(
		  asiosdk
		  URL https://www.steinberg.net/asiosdk
		)
		FetchContent_MakeAvailable(asiosdk)
		include_directories("${asiosdk_SOURCE_DIR}/common")
	ENDIF()

	FetchContent_Declare(
		pythonembedded
		URL https://www.python.org/ftp/python/${PYTHON_VERSION_TO_DOWNLOAD}/python-${PYTHON_VERSION_TO_DOWNLOAD}-embed-amd64.zip
	)
	FetchContent_MakeAvailable(pythonembedded)
	set(PYTHON_EMBEDDED_PATH "${pythonembedded_SOURCE_DIR}")

	FetchContent_Declare(
        winsparkle
        URL https://github.com/vslavik/winsparkle/releases/download/v0.9.2/WinSparkle-0.9.2.zip
    )
    FetchContent_MakeAvailable(winsparkle)
    set(WINSPARKLE_INCLUDE "${CMAKE_CURRENT_BINARY_DIR}/_deps/winsparkle-src/include")
    set(WINSPARKLE_LIBDIR "${CMAKE_CURRENT_BINARY_DIR}/_deps/winsparkle-src/x64/Release")

	if(ASAN)
	add_compile_options(/fsanitize=address)
	endif()
ELSEIF(APPLE)
	IF(UNIVERSAL_BINARY)
		# Use the macPort version of the icu4c library, as the homebrew version is not available as universal binary
		#set(ICU_DEBUG 1)
		set(ICU_ROOT "/opt/local")
	ELSE()
		# For Intel Macs:
		message("Using ICU from homebrew for Intel. If you compile for Apple silicon please update the CMakeLists.txt here")
		set(ICU_ROOT "/usr/local/opt/icu4c")
		# For Apple silicon:
		# set(ICU_ROOT "/opt/homebrew/opt/icu4c")
	ENDIF()
	find_package(ICU REQUIRED data uc)

	# Supress a warning from juce_TargetPlatform by letting it know the build type
	# NOTE that NDEBUG is set automatically in Release
	if (NOT CMAKE_BUILD_TYPE MATCHES Release)
		add_compile_definitions(DEBUG)
	endif()
 
    
    # The JUCE font rendering is really fat on macOS, let us try to disable this flag
    add_definitions(-DJUCE_DISABLE_COREGRAPHICS_FONT_SMOOTHING)
ELSEIF(UNIX)
    # Include useful scripts for CMake
    find_package(PkgConfig REQUIRED)
    find_package(OpenGL)

    # These calls create special `PkgConfig::<MODULE>` variables
    pkg_check_modules(GTK REQUIRED IMPORTED_TARGET gtk+-3.0)
    pkg_check_modules(GLEW REQUIRED IMPORTED_TARGET glew)
    pkg_check_modules(WEBKIT IMPORTED_TARGET webkit2gtk-4.1)
    if (NOT WEBKIT_FOUND EQUAL 1)
        # If 4.1 is not available, we need 4.0
        pkg_check_modules(WEBKIT REQUIRED IMPORTED_TARGET webkit2gtk-4.0)
    endif()
    find_package(ICU REQUIRED data uc)
ENDIF()

# We need to put our own CMake helpers on the module path
list(APPEND CMAKE_MODULE_PATH "${CMAKE_CURRENT_LIST_DIR}/cmake")

# RapidJson is an include-only library, so instead of bothering with their CMake files, just add the include path
set(MANUALLY_RAPID_JSON "${CMAKE_CURRENT_LIST_DIR}/third_party/rapidjson/include")

# Setup pybind11
# Try to find Python executable with fallback from python3 to python
if(NOT PYTHON_EXECUTABLE)
	# Try python3 first
	find_program(PYTHON3_EXECUTABLE python3)
	if(PYTHON3_EXECUTABLE)
		execute_process(
			COMMAND ${PYTHON3_EXECUTABLE} --version
			RESULT_VARIABLE PYTHON3_CHECK_RESULT
			OUTPUT_VARIABLE PYTHON3_VERSION_OUTPUT
			ERROR_VARIABLE PYTHON3_VERSION_ERROR
		)
		if(NOT PYTHON3_CHECK_RESULT)
			# Check if it's Python 3.12+
			set(PYTHON3_VERSION_STRING "${PYTHON3_VERSION_OUTPUT}${PYTHON3_VERSION_ERROR}")
			if(PYTHON3_VERSION_STRING MATCHES "Python ([0-9]+)\\.([0-9]+)")
				set(PYTHON3_DETECTED_MAJOR ${CMAKE_MATCH_1})
				set(PYTHON3_DETECTED_MINOR ${CMAKE_MATCH_2})
				set(PYTHON3_DETECTED_VERSION "${PYTHON3_DETECTED_MAJOR}.${PYTHON3_DETECTED_MINOR}")
				if(PYTHON3_DETECTED_MAJOR EQUAL 3 AND PYTHON3_DETECTED_VERSION VERSION_GREATER_EQUAL "3.12")
					set(PYTHON_EXECUTABLE "${PYTHON3_EXECUTABLE}" CACHE STRING "Specify the Python executable location to be used. This must match the PYTHON_VERSION_TO_EMBED option.")
				else()
					message(WARNING "Found 'python3' but it is version ${PYTHON3_DETECTED_VERSION}, which is less than the required 3.12. Will try 'python' as fallback.")
				endif()
			else()
				message(WARNING "Found 'python3' but could not determine its version. Will try 'python' as fallback.")
			endif()
		endif()
		unset(PYTHON3_EXECUTABLE CACHE)
	endif()

	# If python3 didn't work, try python (but verify it's Python 3, not Python 2)
	if(NOT PYTHON_EXECUTABLE)
		find_program(PYTHON_EXECUTABLE_CANDIDATE python)
		if(PYTHON_EXECUTABLE_CANDIDATE)
			execute_process(
				COMMAND ${PYTHON_EXECUTABLE_CANDIDATE} --version
				RESULT_VARIABLE PYTHON_CHECK_RESULT
				OUTPUT_VARIABLE PYTHON_VERSION_OUTPUT
				ERROR_VARIABLE PYTHON_VERSION_ERROR
			)
			if(NOT PYTHON_CHECK_RESULT)
				# Check if it's Python 3.12+ (not Python 2 or older Python 3)
				set(PYTHON_VERSION_STRING "${PYTHON_VERSION_OUTPUT}${PYTHON_VERSION_ERROR}")
				if(PYTHON_VERSION_STRING MATCHES "Python ([0-9]+)\\.([0-9]+)")
					set(PYTHON_DETECTED_MAJOR ${CMAKE_MATCH_1})
					set(PYTHON_DETECTED_MINOR ${CMAKE_MATCH_2})
					set(PYTHON_DETECTED_VERSION "${PYTHON_DETECTED_MAJOR}.${PYTHON_DETECTED_MINOR}")
					if(PYTHON_DETECTED_MAJOR EQUAL 3 AND PYTHON_DETECTED_VERSION VERSION_GREATER_EQUAL "3.12")
						set(PYTHON_EXECUTABLE "${PYTHON_EXECUTABLE_CANDIDATE}" CACHE STRING "Specify the Python executable location to be used. This must match the PYTHON_VERSION_TO_EMBED option. Fallback to python as python3 was not found.")
					else()
						# python points to Python 2 or Python 3 < 3.12, reject it
						message(WARNING "Found 'python' but it is version ${PYTHON_DETECTED_VERSION}, which is less than the required 3.12. Please install Python 3.12 or later and ensure 'python3' is available.")
					endif()
				else()
					# Could not parse version, reject it
					message(WARNING "Found 'python' but could not determine its version. Please install Python 3.12 or later and ensure 'python3' is available.")
				endif()
			endif()
			unset(PYTHON_EXECUTABLE_CANDIDATE CACHE)
		endif()
	endif()

	# If still not found, provide helpful error
	if(NOT PYTHON_EXECUTABLE)
		message(FATAL_ERROR "Could not find a working Python executable (tried python3 and python). Please install Python 3.12 or later and ensure it is in your PATH.")
	endif()
endif()
IF(WIN32)
	message("USING PYTHON ${PYTHON_EXECUTABLE}")		
ELSE()
	# Pybind11 has the tendency to enable link time optimization (LTO) when it runs on Linux, but sadly I have run into multiple compiler crashes
	# both on gcc 8.5.0 and gcc 9.2.1. The hard core way to disable this is LDFLAGS=--disable-lto, but after looking at the CMakefiles from pybind11 this does archive-iterators:
	set(PYBIND11_LTO_CXX_FLAGS "")
ENDIF()
set(PYBIND11_PYTHON_VERSION ${PYTHON_VERSION_TO_EMBED})
add_subdirectory("third_party/pybind11")

# Define the list of link libraries required on Linux linking with JUCE, this must be used by any executable / module to run standalone
if(UNIX AND NOT APPLE)
	set(LINUX_JUCE_LINK_LIBRARIES
		PkgConfig::WEBKIT 
		PkgConfig::GTK 
		PkgConfig::GLEW 
		Xext 
		X11 
		pthread 
		${CMAKE_DL_LIBS} 
		freetype 
		curl 
		asound)

	# Also, as we will be building a shared module for Python, make sure GCC generates relocatable code suited for inclusion in a shared library
	add_definitions(-fPIC)
	# Pybind11 and gcc cause tons of visibility warnings together. This is the recommended way to get rid of them...
	# https://github.com/pybind/pybind11/discussions/4862
	add_compile_options(-fvisibility=hidden)
ENDIF()

# Include the SQLite wrapper for MidiKraft-database. The EXCLUDE_FROM_ALL is to prevent it from adding to the
# CPack installer on macOS.
add_subdirectory(${CMAKE_CURRENT_LIST_DIR}/third_party/SQLiteCpp EXCLUDE_FROM_ALL)

# Adding JUCE
add_subdirectory("third_party/JUCE" EXCLUDE_FROM_ALL)

# Adding more third party modules
add_subdirectory("third_party/")

# Build a static library from juce 
add_library(juce-static STATIC)
target_link_libraries(juce-static
	PRIVATE
	    juce::juce_audio_basics juce::juce_audio_devices juce::juce_audio_formats
	    juce::juce_audio_processors juce::juce_audio_utils juce::juce_core
            juce::juce_javascript
	    juce::juce_cryptography juce::juce_data_structures juce::juce_dsp
	    juce::juce_events juce::juce_graphics juce::juce_gui_basics
	    juce::juce_gui_extra juce::juce_opengl juce::juce_video
		${LINUX_JUCE_LINK_LIBRARIES}
	PUBLIC
		juce::juce_recommended_config_flags
		juce::juce_recommended_lto_flags
		)

target_compile_definitions(juce-static
	PUBLIC
		JUCE_STANDALONE_APPLICATION=1
                JUCE_MODAL_LOOPS_PERMITTED=1
                JUCE_USE_NATIVE_FILECHOOSERS=1
                JUCE_PLUGINHOST_VST=0
		JUCE_PLUGINHOST_AU=0
		DONT_SET_USING_JUCE_NAMESPACE=1
		JUCE_REPORT_APP_USAGE=0
		JUCE_CHECK_MEMORY_LEAKS=0
		JUCE_QUICKTIME=0
		JUCE_USE_DIRECTWRITE=1
		#JUCE_DIRECT2D=1  # That doesn't work, and the JUCE forum is full of confusing threads about Direct2D and font rendering
		JUCE_CATCH_UNHANDLED_EXCEPTIONS=0
		JUCE_COREGRAPHICS_DRAW_ASYNC=1
		JUCE_WIN_PER_MONITOR_DPI_AWARE=1
		JUCE_USE_FLAC=1
                JUCE_WEB_BROWSER=$<BOOL:${ORM_WEB_EDITOR}>
		# JUCE_USE_WINRT_MIDI=1 # So much doesn't work when activating this that this is really scary
	INTERFACE
		$<TARGET_PROPERTY:juce-static,COMPILE_DEFINITIONS>)

if(ORM_WEB_EDITOR)
    set(ORM_WEBVIEW2_SDK "" CACHE PATH "Microsoft.Web.WebView2 NuGet package directory")
    if(NOT EXISTS "${ORM_WEBVIEW2_SDK}/build/native/include/WebView2.h")
        message(FATAL_ERROR "Set ORM_WEBVIEW2_SDK to an installed Microsoft.Web.WebView2 package")
    endif()
    if(NOT CMAKE_SIZEOF_VOID_P EQUAL 8 OR CMAKE_SYSTEM_PROCESSOR MATCHES "ARM64|arm64")
        message(FATAL_ERROR "ORM_WEB_EDITOR currently requires Windows x64")
    endif()
    target_compile_definitions(juce-static PUBLIC JUCE_USE_WIN_WEBVIEW2_WITH_STATIC_LINKING=1)
    target_include_directories(juce-static SYSTEM PUBLIC "${ORM_WEBVIEW2_SDK}/build/native/include")
    target_link_libraries(juce-static PUBLIC "${ORM_WEBVIEW2_SDK}/build/native/x64/WebView2LoaderStatic.lib" version shlwapi)
endif()

target_include_directories(juce-static
	INTERFACE
		$<TARGET_PROPERTY:juce-static,INCLUDE_DIRECTORIES>)

set_target_properties(juce-static PROPERTIES
	POSITION_INDEPENDENT_CODE TRUE
	VISIBILITY_INLINES_HIDDEN TRUE
	C_VISIBILITY_PRESET hidden
	CXX_VISIBILITY_PRESET hidden)

# Add more third party libraries
set(JSON_BuildTests OFF CACHE INTERNAL "")
add_subdirectory(third_party/json)
option(JSON_VALIDATOR_INSTALL "" OFF)
add_subdirectory(third_party/json-schema-validator)
option(FMT_INSTALL "" OFF)
add_subdirectory(third_party/fmt)
option(SPDLOG_FMT_EXTERNAL "" ON)
add_subdirectory(third_party/spdlog)

# Import MidiKraft infrastructure 
add_subdirectory(juce-utils)
add_subdirectory(juce-widgets)
option(MIDIKRAFT_BUILD_LIBRARIAN "" ON)
option(MIDIKRAFT_BUILD_DATABASE "" ON)
add_subdirectory(MidiKraft)

# Import the synths currently supported
add_subdirectory(synths/access-virus)
add_subdirectory(synths/bcr2000)
add_subdirectory(synths/kawai-k3)
add_subdirectory(synths/oberheim-matrix1000)
add_subdirectory(synths/roland-mks80)
add_subdirectory(synths/sequential-rev2)
add_subdirectory(synths/sequential-ob6)

# Add the generic adaptations module, that allows to define synths via Python
add_subdirectory(adaptations)

# Add the pytchirp module that exposes the synths to Python
add_subdirectory(pytschirp)

# Main module
add_subdirectory(The-Orm)

option(BUILD_UNIT_TESTS "Build the Orm C++ regression tests" OFF)
if(BUILD_UNIT_TESTS)
	add_executable(patch_database_migration_test
		tests/patch_database_migration_test.cpp
		tests/bank_dump_capability_test.cpp
		tests/patch_list_fill_test.cpp
		tests/patch_database_search_test.cpp
		tests/user_bank_save_test.cpp
		tests/bank_send_test.cpp
		tests/trigon_rename_test.cpp
		tests/upload_handshake_test.cpp
		tests/patch_event_test.cpp
		tests/synth_parameters_test.cpp
		tests/matrix1000_parameters_test.cpp
		tests/test_helpers.h
		The-Orm/UserBankFactory.cpp)
	target_include_directories(patch_database_migration_test PRIVATE
		${CMAKE_CURRENT_LIST_DIR}
		${CMAKE_CURRENT_LIST_DIR}/MidiKraft
		${CMAKE_CURRENT_LIST_DIR}/MidiKraft/base/include
		${CMAKE_CURRENT_LIST_DIR}/MidiKraft/librarian
		${CMAKE_CURRENT_LIST_DIR}/third_party/doctest
		${CMAKE_CURRENT_LIST_DIR}/third_party/SQLiteCpp/include)
	target_compile_definitions(patch_database_migration_test PRIVATE
		KNOBKRAFT_TEST_SOURCE_DIR="${CMAKE_CURRENT_LIST_DIR}")
    target_link_libraries(patch_database_migration_test PRIVATE
		midikraft-database
		knobkraft-generic-adaptation
		midikraft-access-virus
		midikraft-oberheim-matrix1000
		midikraft-sequential-rev2
		SQLiteCpp)
	if(WIN32)
		# Matrix1000Patch uses ICU for patch names. The tests run outside The-Orm.
		add_custom_command(TARGET patch_database_migration_test POST_BUILD
			COMMAND ${CMAKE_COMMAND} -E copy_if_different
				"${icu_SOURCE_DIR}/bin64/icuuc78.dll" "${icu_SOURCE_DIR}/bin64/icudt78.dll"
				"$<TARGET_FILE_DIR:patch_database_migration_test>")
	endif()

	add_executable(patch_text_test
		tests/patch_text_test.cpp
		The-Orm/PatchDiff.cpp
		The-Orm/PatchTextBox.cpp)
	target_include_directories(patch_text_test PRIVATE
		${CMAKE_CURRENT_LIST_DIR}
		${CMAKE_CURRENT_LIST_DIR}/third_party/doctest)
	target_link_libraries(patch_text_test PRIVATE midikraft-database knobkraft-generic-adaptation)
	enable_testing()
	add_test(NAME patch_text_test COMMAND patch_text_test)
endif()
