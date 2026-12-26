# The release: one folder with everything the fleet needs at run time, so that nobody has to install anything.
#   npm ci --omit=dev --prefix commander
#   npm ci --prefix app && npm run pack --prefix app
#   tools/get-speech.sh
#   cmake --install build --prefix <folder>      the folder
#   cpack --config build/CPackConfig.cmake       the zip (Windows) or tar.gz (Linux)
get_filename_component(sen_root "${sen_DIR}/../.." ABSOLUTE)
set(root ${CMAKE_SOURCE_DIR})

# sen without its Python parts, which need a Python of their own, and without its desktop explorer, which needs OpenGL and X11
# of the system. The web explorer is in.
if(WIN32)
  install(DIRECTORY ${sen_root}/bin/ DESTINATION bin FILES_MATCHING PATTERN "*.exe" PATTERN "*.dll"
    PATTERN "py.dll" EXCLUDE PATTERN "py_interface.dll" EXCLUDE PATTERN "explorer.dll" EXCLUDE)
else()
  install(DIRECTORY ${sen_root}/bin/ DESTINATION bin USE_SOURCE_PERMISSIONS PATTERN "sen-mcp-gateway*" EXCLUDE)
  install(DIRECTORY ${sen_root}/lib/ DESTINATION lib USE_SOURCE_PERMISSIONS PATTERN "*.a" EXCLUDE
    PATTERN "libpy*" EXCLUDE PATTERN "sen_db_python.so" EXCLUDE PATTERN "libexplorer.so" EXCLUDE PATTERN "libSDL2*" EXCLUDE)
endif()

# Our own packages, next to those of sen.
set_target_properties(rpr_fom iris fleet PROPERTIES INSTALL_RPATH "$ORIGIN")
install(TARGETS rpr_fom iris fleet RUNTIME DESTINATION bin LIBRARY DESTINATION lib ARCHIVE DESTINATION unused EXCLUDE_FROM_ALL)

# The runtime of the compiler.
if(MSVC)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_DESTINATION bin)
  include(InstallRequiredSystemLibraries)
  if(NOT CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS)
    message(WARNING "The Microsoft C++ runtime was not found, so the release will lack it")
  endif()
elseif(UNIX)
  foreach(name libstdc++.so.6 libgcc_s.so.1)
    execute_process(COMMAND ${CMAKE_CXX_COMPILER} -print-file-name=${name} OUTPUT_VARIABLE file OUTPUT_STRIP_TRAILING_WHITESPACE)
    get_filename_component(file "${file}" REALPATH)
    install(PROGRAMS ${file} DESTINATION lib RENAME ${name})
  endforeach()
endif()

# The window: Electron with our files, which app/pack.js puts into build/app, and a small program in the top folder that starts it.
# It also has the Node that runs the commander. The program sits in a folder of its own, as it comes with some twenty files.
if(WIN32)
  enable_language(RC) # for the icon
  string(REPLACE "." "," version_numbers ${PROJECT_VERSION}.0)
  configure_file(${root}/app/launcher.rc.in launcher.rc @ONLY)
  add_executable(launcher WIN32 ${root}/app/launcher.cpp ${CMAKE_CURRENT_BINARY_DIR}/launcher.rc)
  target_compile_definitions(launcher PRIVATE UNICODE)
  set_target_properties(launcher PROPERTIES OUTPUT_NAME Fleet MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
else()
  add_executable(launcher ${root}/app/launcher.cpp)
  # File managers take a position-independent program for a library and do not start it.
  set_target_properties(launcher PROPERTIES OUTPUT_NAME fleet POSITION_INDEPENDENT_CODE OFF)
  target_link_options(launcher PRIVATE -no-pie -static)
endif()
install(TARGETS launcher RUNTIME DESTINATION .)
install(CODE "if(NOT EXISTS \"${CMAKE_BINARY_DIR}/app\")
  message(FATAL_ERROR \"Run npm ci --prefix app and npm run pack --prefix app first\")
endif()
if(NOT EXISTS \"${root}/.speech/voice/tokens.txt\")
  message(FATAL_ERROR \"Run tools/get-speech.sh first\")
endif()")
install(DIRECTORY ${CMAKE_BINARY_DIR}/app DESTINATION . USE_SOURCE_PERMISSIONS)
install(DIRECTORY ${root}/.speech/ DESTINATION speech)

# The license of Node. Those of Electron and Chromium are in the folder app.
find_program(NODE node REQUIRED)
execute_process(COMMAND ${NODE} -p process.execPath OUTPUT_VARIABLE node_file OUTPUT_STRIP_TRAILING_WHITESPACE)
file(TO_CMAKE_PATH "${node_file}" node_file)
get_filename_component(node_folder ${node_file} DIRECTORY)
find_file(NODE_LICENSE LICENSE PATHS ${node_folder} ${node_folder}/.. NO_DEFAULT_PATH REQUIRED)

# The same folders as in the repository, so that the same configuration works.
install(DIRECTORY ${root}/config ${root}/models ${root}/web DESTINATION .)
install(FILES ${root}/heights/README.txt DESTINATION heights) # the heights themselves are a release of their own
install(FILES ${root}/tools/package.json ${root}/tools/play.js DESTINATION tools)
install(DIRECTORY ${root}/submodules/jsbsim/aircraft ${root}/submodules/jsbsim/engine ${root}/submodules/jsbsim/systems
  DESTINATION submodules/jsbsim)
install(CODE "if(NOT EXISTS \"${root}/commander/node_modules\")
  message(FATAL_ERROR \"Run npm ci --omit=dev --prefix commander first\")
endif()")
install(DIRECTORY ${root}/commander DESTINATION .)

install(FILES ${root}/LICENSE ${root}/NOTICE ${root}/THIRD-PARTY.md DESTINATION .)
install(FILES ${root}/licenses/GPL-2.0.txt DESTINATION licenses) # of some aircraft of JSBSim
install(FILES ${sen_root}/LICENSE.txt DESTINATION licenses RENAME sen.txt)
install(DIRECTORY ${sen_root}/foss_licenses/ DESTINATION licenses/sen)
install(FILES ${root}/submodules/jsbsim/COPYING DESTINATION licenses RENAME JSBSim.txt)
install(FILES ${NODE_LICENSE} DESTINATION licenses RENAME Node.txt)
install(FILES ${root}/licenses/speech.txt DESTINATION licenses)

if(WIN32)
  set(START_HINT "Double-click Fleet.exe. If Windows warns about an unknown publisher: More info > Run anyway.")
  configure_file(README.txt.in README.txt @ONLY NEWLINE_STYLE WIN32)
  configure_file(browser.bat browser.bat @ONLY NEWLINE_STYLE WIN32)
  install(PROGRAMS ${CMAKE_CURRENT_BINARY_DIR}/browser.bat DESTINATION tools)
  set(CPACK_GENERATOR ZIP)
  set(platform windows-x64)
else()
  set(START_HINT "Double-click fleet, or run ./fleet in a terminal. Needs a desktop and glibc 2.35 (Ubuntu 22.04) or later.")
  configure_file(README.txt.in README.txt @ONLY)
  install(PROGRAMS browser.sh DESTINATION tools)
  set(CPACK_GENERATOR TGZ)
  set(platform linux-x64)
endif()
install(FILES ${CMAKE_CURRENT_BINARY_DIR}/README.txt DESTINATION .)

set(CPACK_PACKAGE_FILE_NAME fleet-${PROJECT_VERSION}-${platform})
set(CPACK_PACKAGE_DIRECTORY ${CMAKE_BINARY_DIR})
set(CPACK_VERBATIM_VARIABLES ON)
include(CPack)
