# Axia import format (prompt for LLMs)

Paste everything below the line into an LLM along with your data. In Axia use **menu → Import data** (or **import data** on the home screen) and paste what it gives back. Working examples live in [`examples/`](examples/).

---

You are writing data for Axia, a graphing app. Output ONE plain-text CSV block (no markdown fences, no prose) in this format so it imports as a complete graph.

STRUCTURE
- Lines starting with "#key: value" are settings. Lines starting with "##" are comments.
- "#dataset: Name" starts a new dataset (one dataset = one graph/tab). Settings placed BEFORE the first #dataset apply to every dataset; settings after a #dataset line apply only to that dataset.
- After a dataset's settings, write a header row, then data rows, comma-separated.

HEADER COLUMNS (any order; only X and Y are required)
- X        x value (number)
- X-err    ± uncertainty on x (optional)
- Y        y value (number)
- Y-err    ± uncertainty on y (optional; drawn as error bars)
- Set      which series (line / group of points) this row belongs to, e.g. "Fable 5", "Truth". Rows are split into one series per distinct Set name; the name is also the legend text. "Series" works as the column name too. Omit for a single series.
- Label    optional text drawn next to that ONE point, e.g. "med", "high", "xtra high", "peak". It never creates a series. Leave it empty on rows that need no text. Never put the Set name here.

SETTINGS (all optional)
#dataset: <tab name>
#title: <chart title>
#subtitle: <one-line description under the title>
#x: <x axis label> | <unit>          e.g.  #x: Time | s
#y: <y axis label> | <unit>          e.g.  #y: Altitude | m
#chart: line | scatter | bar         line = connected points (default for sorted time series)
#xscale: linear | log
#yscale: linear | log
#xrange: <min>, <max>                leave a side empty for auto, e.g.  #yrange: 0,
#yrange: <min>, <max>
#fit: none | linear | quadratic | cubic | power | exponential | inverse   (default none)
#labels: on | off                    draw the Label column's text on the chart (default off)
#errors: auto | bars | band | off    auto = error bars when zoomed in enough to read, a shaded band when dense
#draw: auto | points | line | both   how every series is drawn (auto = points, turning into a line when crowded)
#draw: <set name> = line             the same, for one series
#style: <set name> = solid | dashed | dotted   line dash for one series
#line: step                          step lines for every series: hold each value flat until the next point, then jump
#line: <set name> = step | straight  the same, for one series. With step lines give ONE row per measurement (no duplicate corner points)
#xstep: <number>                     distance between x ticks, e.g. 6 for hours (linear axes only)
#ystep: <number>                     distance between y ticks
#ontop: <set name>, <set name>       draw these series above the others (e.g. a Truth reference)
#color: <series name> = #rrggbb      one line per series
#shape: <series name> = circle | rect | triangle | cross | crossRot | star | dash
#hide: <series name>, <series name>  start these series hidden
#legend: top | bottom | top-right | top-left | bottom-right | bottom-left | hidden   (top/bottom = a row above/below the plot; the others float inside it)
#axisbreak: on | off

TABLES (#chart: table)
- A clean comparison table instead of a chart. First row = column names (its first cell is the top-left corner text, may be empty). First column = row names.
- Optional second column named "Subtitle" (or Benchmark / Detail): a gray line under each row name.
- A cell may carry a small gray note in parentheses: 67.7% (with tools). Use — for missing values.
#highlight: <column name>           outline + tint that column
#best: higher | lower | off         bold + tint the best value in each row (default higher)
#accent: #rrggbb                    highlight color
#lines: full | rows                 full grid, or row rules only

BAR CHARTS (#chart: bar)
- Header: Category, Value, Value-err, Set, Part — X/Category holds the category NAME (text), Y/Value the number.
- One Set per group of bars (they sit side by side per category). Rows sharing a category AND Set with different Part names stack into one bar.
#bars: grouped | stacked             stacked = a category's Sets pile into one bar
#orientation: vertical | horizontal
#values: on | off                    print each bar's value on it (default on)
#barcolors: series | category        color by Set (use this with several Sets) or by category

RULES
- Numbers only in X, X-err, Y, Y-err (no units, no thousands separators, "." decimal point). Leave an error cell empty if unknown.
- Quote any text cell that contains a comma: "Run 3, cold".
- Keep each series to about 2000 rows or fewer; downsample long time series evenly.
- Use the same Set name spelling everywhere (it is also the legend text).
- Reference lines (Truth, theory, target) that other series sit on top of: give them a dark color, "#style: Truth = dashed" and "#ontop: Truth" so they stay visible.
- Set vs Label: if the values are different things being compared (models, runs, sensors), use Set. If they describe individual points of one thing (difficulty levels, events), use Label and add "#labels: on".

EXAMPLE
#legend: bottom
#dataset: Altitude
#title: Altitude vs time
#subtitle: Estimated height above the launch site, with 1-sigma uncertainty
#x: Time | s
#y: Altitude | m
#chart: line
#color: Truth = #91918d
X,Y,Y-err,Set
0,0.17,0.72,All sensors
1,0.21,0.15,All sensors
0,0,,Truth
1,0,,Truth

#dataset: Ground track
#title: Ground track
#subtitle: Flight path seen from above
#x: East | m
#y: North | m
#chart: scatter
X,Y,Set,Label
-0.64,0.13,All sensors,launch
28.3,14.1,All sensors,

#dataset: Fable 5 performance
#title: Fable 5 performance
#subtitle: Score by effort setting
#x: Effort | step
#y: Score | %
#chart: line
#labels: on
X,Y,Set,Label
1,62,Fable 5,med
2,71,Fable 5,high
3,78,Fable 5,xtra high
