add_executable(flight_tests flight/flight_tests.cpp)
target_link_libraries(flight_tests PRIVATE flight)
target_compile_definitions(flight_tests PRIVATE
  MODEL_FOLDER="${CMAKE_SOURCE_DIR}/models" JSBSIM_FOLDER="${CMAKE_SOURCE_DIR}/submodules/jsbsim")

# One test for each kind of flight, so that ctest can run them side by side.
foreach(kind level high turn climb speed rough-air route orbit hard-turn pull-up dive parts loop immelmann split-s barrel-roll
        aileron-roll half-cuban-eight wingover formation avoidance chase mock-fight visitors many flares shots crashes ground refusals
        circling/a320 circling/a4 circling/b737 circling/c130 circling/c172 circling/c310 circling/f15 circling/f16 circling/p51d
        circling/t38 figures/a4 figures/f15 figures/f16 figures/p51d figures/t38 sequence holding search arrival drawn-line
        exercise by-hand hand-brakes tactic team together shapes display tow failures)
  add_test(NAME flight/${kind} COMMAND flight_tests ${kind})
endforeach()

# Fights and orders that differ by a number, a few in each test.
add_executable(survival_tests flight/survival_tests.cpp)
target_link_libraries(survival_tests PRIVATE flight)
target_compile_definitions(survival_tests PRIVATE
  MODEL_FOLDER="${CMAKE_SOURCE_DIR}/models" JSBSIM_FOLDER="${CMAKE_SOURCE_DIR}/submodules/jsbsim")
foreach(kind huelva low orders tactics teams failures low-hills orders-hills)
  foreach(first 1 5 9 13)
    math(EXPR last "${first} + 3")
    add_test(NAME survival/${kind}-${first} COMMAND survival_tests ${kind} ${first} ${last})
  endforeach()
endforeach()

# The tests of the commander, the web page and the whole program are in JavaScript.
find_program(NODE node)
if(NODE)
  add_test(NAME commander COMMAND ${NODE} --test commander/commander.test.js commander/phrases.test.js commander/assistant.test.js commander/mending.test.js commander/models.test.js commander/effects.test.js WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
  if(BUILD_FLEET)
    add_subdirectory(guests)
  endif()
  if(BUILD_FLEET AND UNIX)
    get_filename_component(sen_root "${sen_DIR}/../.." ABSOLUTE)
    file(GLOB files RELATIVE ${CMAKE_CURRENT_SOURCE_DIR}/e2e CONFIGURE_DEPENDS e2e/*.test.js)
    list(REMOVE_ITEM files play.test.js window.test.js) # for releases only
    foreach(file ${files})
      string(REPLACE ".test.js" "" kind ${file})
      add_test(NAME e2e/${kind} COMMAND ${NODE} --test e2e/${file} WORKING_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR})
      # They need the computer to themselves: they check that the simulation keeps up, or draw without a graphics card.
      set_tests_properties(e2e/${kind} PROPERTIES LABELS e2e RUN_SERIAL TRUE TIMEOUT 1200 ENVIRONMENT
        "SEN=${sen_root}/bin/sen;LD_LIBRARY_PATH=${sen_root}/lib:${CMAKE_BINARY_DIR}/lib")
    endforeach()
  endif()
endif()
