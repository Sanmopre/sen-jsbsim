cmake_minimum_required(VERSION 3.22)
project(sen-jsbsim VERSION 0.0.4 LANGUAGES C CXX)
if(WIN32)
  enable_language(RC) # the icon of the program
endif()

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Release CACHE STRING "" FORCE)
endif()
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

# JSBSim comes with the repository: its aircraft data is needed at run time as well.
if(NOT EXISTS ${CMAKE_CURRENT_SOURCE_DIR}/submodules/jsbsim/CMakeLists.txt)
  message(FATAL_ERROR "JSBSim is missing: run git submodule update --init")
endif()
set(BUILD_DOCS OFF CACHE BOOL "" FORCE)
set(BUILD_PYTHON_MODULE OFF CACHE BOOL "" FORCE)
add_subdirectory(submodules/jsbsim EXCLUDE_FROM_ALL)

add_subdirectory(flight)

add_executable(tune tools/tune.cpp)
target_link_libraries(tune PRIVATE flight)
add_executable(measure tools/measure.cpp)
target_link_libraries(measure PRIVATE flight)

# Without sen only the flight library, its tests and its tools are built.
option(BUILD_FLEET "Build the sen package" ON)
if(BUILD_FLEET)
  find_package(sen REQUIRED CONFIG) # -Dsen_DIR=<sen release>/cmake/sen
  add_subdirectory(fom)
  add_subdirectory(iris)
  add_subdirectory(fleet)
  add_subdirectory(release)
endif()

enable_testing()
add_subdirectory(tests)
