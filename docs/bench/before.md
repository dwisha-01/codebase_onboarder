Run 2026-12-22 06:39 UTC on linux x64, 2× Intel(R) Xeon(R) Processor @ 2.10GHz, 8 GB RAM, Node v22.23.5, onboarder 9f64257.

### expressjs/express

Commit `43fca52`, 216 files, 911 chunks (911 embedded). Providers: embedding fake, generation fake.

| Stage            |       Time |     Peak RSS |
| ---------------- | ---------: | -----------: |
| clone            |     0.55 s |     237.9 MB |
| scan             |     0.13 s |       244 MB |
| analyze          |     1.72 s |     287.8 MB |
| graph            |     0.14 s |     288.2 MB |
| chunk            |     0.13 s |     289.8 MB |
| embed            |     1.97 s |       309 MB |
| first Ask answer |     0.06 s |     309.4 MB |
| **total**        | **4.70 s** | **309.4 MB** |

### pallets/flask

Commit `49943b5`, 229 files, 1372 chunks (1372 embedded). Providers: embedding fake, generation fake.

| Stage            |       Time |     Peak RSS |
| ---------------- | ---------: | -----------: |
| clone            |     0.57 s |     240.6 MB |
| scan             |     0.17 s |     246.2 MB |
| analyze          |     0.51 s |     258.1 MB |
| graph            |     0.17 s |     258.4 MB |
| chunk            |     0.21 s |     261.2 MB |
| embed            |     2.30 s |     285.4 MB |
| first Ask answer |     0.06 s |     286.7 MB |
| **total**        | **3.99 s** | **286.7 MB** |

### nestjs/nest

Commit `4e115d6`, 2837 files, 13558 chunks (13508 embedded). Providers: embedding fake, generation fake.

| Stage            |       Time |     Peak RSS |
| ---------------- | ---------: | -----------: |
| clone            |     1.26 s |     244.8 MB |
| scan             |     1.82 s |     254.9 MB |
| analyze          |     13.5 s |     545.7 MB |
| graph            |     1.85 s |     558.7 MB |
| chunk            |     1.54 s |     583.3 MB |
| embed            |     25.2 s |     642.5 MB |
| first Ask answer |     0.72 s |     712.8 MB |
| **total**        | **45.9 s** | **712.8 MB** |
