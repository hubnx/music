Stand-ins for ACE-Step and PyTorch with just the calls the engine makes, so its tests run on any
computer. Environment variables steer them (`STAND_IN_*`, read at each call); every call is kept in
`acestep._stand_in.calls`, and also written to the file `STAND_IN_CALLS` names, for tests that run
the engine as a separate process.
