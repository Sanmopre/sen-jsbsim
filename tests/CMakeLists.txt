add_executable(flight_tests flight/flight_tests.cpp)
target_link_libraries(flight_tests PRIVATE flight)
target_compile_definitions(flight_tests PRIVATE
  MODEL_FOLDER="${CMAKE_SOURCE_DIR}/models" JSBSIM_FOLDER="${CMAKE_SOURCE_DIR}/submodules/jsbsim")

# One test for each kind of flight, so that ctest can run them side by side.
foreach(kind level high turn climb speed rough-air route orbit hard-turn pull-up parts loop immelmann split-s barrel-roll
        aileron-roll half-cuban-eight wingover formation avoidance chase mock-fight many flares crashes refusals)
  add_test(NAME flight/${kind} COMMAND flight_tests ${kind})
endforeach()

# The tests of the commander, the web page and the whole program are in JavaScript.
find_program(NODE node)
if(NODE)
  add_test(NAME commander COMMAND ${NODE} --test commander/commander.test.js WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
  if(BUILD_FLEET AND UNIX)
    get_filename_component(sen_root "${sen_DIR}/../.." ABSOLUTE)
    foreach(kind fleet commander web huelva)
      add_test(NAME e2e/${kind} COMMAND ${NODE} --test e2e/${kind}.test.js WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
      set_tests_properties(e2e/${kind} PROPERTIES TIMEOUT 400 ENVIRONMENT
        "SEN=${sen_root}/bin/sen;LD_LIBRARY_PATH=${sen_root}/lib:${CMAKE_BINARY_DIR}/lib")
    endforeach()
    # These need the computer to themselves: they check that the simulation keeps up, or draw without a graphics card.
    set_tests_properties(e2e/fleet e2e/web e2e/huelva PROPERTIES RUN_SERIAL TRUE)
  endif()
endif()
