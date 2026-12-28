/* dwgconv: one executable holding GNU LibreDWG's dwg2dxf and dxf2dwg programs,
   so 2DCAD ships the (large) library code once instead of twice.
   Usage: dwgconv dwg2dxf [dwg2dxf options...]
          dwgconv dxf2dwg [dxf2dwg options...]
   Also works when renamed/copied to dwg2dxf(.exe) or dxf2dwg(.exe).
   Copyright (C) 2026 the 2DCAD authors.
   This program is free software: you can redistribute it and/or modify it under
   the terms of the GNU General Public License as published by the Free Software
   Foundation, either version 3 of the License, or (at your option) any later version.
   The two programs and the library are GNU LibreDWG, Copyright (C) Free Software
   Foundation, Inc., GPLv3 or later. See LICENSE and NOTICE.md. */
#include <stdio.h>
#include <string.h>

int dwg2dxf_main (int argc, char *argv[]);
int dxf2dwg_main (int argc, char *argv[]);

static const char *
base (const char *p)
{
  const char *b = p;
  for (; *p; p++)
    if (*p == '/' || *p == '\\')
      b = p + 1;
  return b;
}

int
main (int argc, char *argv[])
{
  const char *me = base (argv[0]);
  if (!strncmp (me, "dwg2dxf", 7))
    return dwg2dxf_main (argc, argv);
  if (!strncmp (me, "dxf2dwg", 7))
    return dxf2dwg_main (argc, argv);
  if (argc >= 2 && !strcmp (argv[1], "dwg2dxf"))
    return dwg2dxf_main (argc - 1, argv + 1);
  if (argc >= 2 && !strcmp (argv[1], "dxf2dwg"))
    return dxf2dwg_main (argc - 1, argv + 1);
  fprintf (stderr, "Usage: %s dwg2dxf|dxf2dwg [options] FILES...\n"
                   "GNU LibreDWG converters for 2DCAD (GPLv3+).\n", me);
  return 2;
}
