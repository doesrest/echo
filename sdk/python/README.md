# Echo for Python

Record what your agent does, step by step. It needs Python 3.10 and nothing else.

```python
import os
from doesrest_echo import Echo

echo = Echo(os.environ["ECHO_KEY"], url="http://localhost:3000")

with echo.runs.record("Reporter", name="Weekly report") as run:
    with run.step("tool", "open_sheet", input="Sales") as step:
        step["output"] = open_sheet("Sales")
    run.output = summarize(step["output"])
```

Leave out `url` to use the hosted version at echo.does.rest.

`record` finishes the run for you. If your code raises, the run and the step are marked as failed and the error goes on.

Mistakes raise an `EchoError` with `status` and, for input errors, `field`.
