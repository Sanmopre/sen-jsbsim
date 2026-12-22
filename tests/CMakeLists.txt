add_executable(flight_tests flight/flight_tests.cpp)
target_link_libraries(flight_tests PRIVATE flight)
target_compile_definitions(flight_tests PRIVATE
  MODEL_FOLDER="${CMAKE_SOURCE_DIR}/models" JSBSIM_FOLDER="${CMAKE_SOURCE_DIR}/submodules/jsbsim")

# One test for each kind of flight, so that ctest can run them side by side.
foreach(kind level turn climb speed rough-air route orbit hard-turn pull-up parts loop immelmann split-s barrel-roll
        aileron-roll half-cuban-eight wingover formation avoidance chase mock-fight many refusals)
  add_test(NAME flight/${kind} COMMAND flight_tests ${kind})
endforeach()
