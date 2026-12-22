Run 2026-12-22 06:53 UTC on linux x64, 2× Intel(R) Xeon(R) Processor @ 2.10GHz, 8 GB RAM, Node v22.23.5, onboarder 9f64257.

### expressjs/express

Commit `43fca52`, 216 files, 911 chunks (490 embedded). Providers: embedding fake, generation fake.

| Stage                         |       Time |     Peak RSS |
| ----------------------------- | ---------: | -----------: |
| clone                         |     0.63 s |     242.3 MB |
| scan                          |     0.19 s |     247.8 MB |
| analyze                       |     1.65 s |     285.1 MB |
| graph                         |     0.11 s |     285.5 MB |
| chunk                         |     0.12 s |     287.4 MB |
| embed                         |     0.62 s |     302.7 MB |
| first Ask answer              |     0.04 s |     302.8 MB |
| **total**                     | **3.37 s** | **302.9 MB** |
| analyze the same commit again |     0.36 s |     302.9 MB |

The repeat returned the cached analysis.

### pallets/flask

Commit `49943b5`, 229 files, 1372 chunks (860 embedded). Providers: embedding fake, generation fake.

| Stage                         |       Time |     Peak RSS |
| ----------------------------- | ---------: | -----------: |
| clone                         |     0.57 s |     242.9 MB |
| scan                          |     0.20 s |     248.9 MB |
| analyze                       |     0.67 s |     261.3 MB |
| graph                         |     0.20 s |     261.4 MB |
| chunk                         |     0.18 s |     264.2 MB |
| embed                         |     1.90 s |     287.3 MB |
| first Ask answer              |     0.07 s |     287.7 MB |
| **total**                     | **3.79 s** | **287.7 MB** |
| analyze the same commit again |     0.36 s |     287.7 MB |

The repeat returned the cached analysis.

### nestjs/nest

Commit `4e115d6`, 2837 files, 13558 chunks (8358 embedded). Providers: embedding fake, generation fake.

| Stage                         |       Time |     Peak RSS |
| ----------------------------- | ---------: | -----------: |
| clone                         |     1.28 s |       248 MB |
| scan                          |     1.77 s |     246.3 MB |
| analyze                       |     12.7 s |     546.2 MB |
| graph                         |     1.52 s |     557.6 MB |
| chunk                         |     1.86 s |     582.4 MB |
| embed                         |     9.51 s |     632.5 MB |
| first Ask answer              |     0.43 s |     669.8 MB |
| **total**                     | **29.1 s** | **669.9 MB** |
| analyze the same commit again |     0.47 s |     669.9 MB |

The repeat returned the cached analysis.
