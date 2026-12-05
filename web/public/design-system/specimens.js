const byId = (id) => document.getElementById(id);

const stories = {
  capacity: [
    ["Supply is tight", "Industry blog · Sep 28", "Buyers renewing high-end memory contracts are facing tighter supply."],
    ["Impact varies by segment", "Finance forum · Sep 28", "Conventional memory buyers still have more options."],
  ],
  duration: [
    ["Tight supply could push prices higher", "Finance forum · Sep 30", "If the shortage lasts into next year, buyers renegotiating contracts will have fewer options."],
    ["New capacity could ease pressure", "Industry blog · Sep 30", "New capacity could come online sooner than buyers expect."],
  ],
  scope: [
    ["Tightness is concentrated in HBM", "News desk · Oct 1", "The reported supply pressure is concentrated in high-bandwidth memory."],
    ["Other segments may feel it too", "Finance forum · Oct 1", "Shifting capacity toward HBM could also tighten conventional supply."],
  ],
};

const storyButtons = [...document.querySelectorAll("[data-story]")];

function selectStory(story) {
  for (const button of storyButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.story === story));
  }
  const list = byId("branches");
  list.replaceChildren();
  for (const [argument, source, excerpt] of stories[story]) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = argument;
    button.onclick = () => {
      for (const branch of list.children) {
        branch.setAttribute("aria-pressed", String(branch === button));
      }
      byId("source").textContent = source;
      byId("excerpt").textContent = excerpt;
    };
    list.append(button);
  }
  list.firstElementChild.click();
}

for (const button of storyButtons) {
  button.onclick = () => selectStory(button.dataset.story);
}
byId("inspect-note").addEventListener("click", () => selectStory("duration"));
selectStory("duration");

byId("follow").onclick = (event) => {
  const button = event.currentTarget;
  const following = button.getAttribute("aria-pressed") !== "true";
  button.setAttribute("aria-pressed", String(following));
  button.textContent = following ? "Following story" : "Follow story";
  byId("follow-status").textContent = following ? "Story followed for this preview." : "Story unfollowed.";
};

const form = byId("search");
const rows = [...byId("stocks").tBodies[0].rows];
function filterTickers(query) {
  for (const row of rows) {
    row.hidden = !row.cells[0].textContent.toLowerCase().includes(query.toLowerCase());
  }
  byId("no-results").hidden = rows.some((row) => !row.hidden);
}
form.addEventListener("submit", (event) => {
  event.preventDefault();
  filterTickers(byId("query").value.trim());
});
form.addEventListener("reset", () => filterTickers(""));

const market = [
  { date: "Sep 27", price: null, mentions: 29, sentiment: -.18 },
  { date: "Sep 28", price: 826, mentions: 0, sentiment: 0 },
  { date: "Sep 29", price: 841, mentions: 200, sentiment: .24 },
  { date: "Sep 30", price: 854, mentions: 1133, sentiment: null, highlight: true },
  { date: "Oct 1", price: 838, mentions: 501, sentiment: null },
];
const canvas = document.querySelector("canvas");
const dates = document.querySelector(".dates");
const context = canvas.getContext("2d");
const palette = getComputedStyle(document.documentElement);
const color = (token) => palette.getPropertyValue(token).trim();
let selectedDate = 3;

function draw() {
  const { width, height } = canvas.getBoundingClientRect();
  const ratio = window.devicePixelRatio || 1;
  canvas.width = width * ratio;
  canvas.height = height * ratio;
  context.scale(ratio, ratio);
  const x = (index) => 84 + (width - 84) * (index + .5) / market.length;
  const tracks = [
    { key: "price", label: "PRICE · USD", min: 800, max: 880, token: "--price" },
    { key: "mentions", label: "MENTIONS", min: 0, max: 1200, token: "--attention" },
    { key: "sentiment", label: "SENTIMENT", min: -1, max: 1, token: "--ink" },
  ];
  function line(x1,y1,x2,y2,token) {
    context.strokeStyle = color(token);
    context.beginPath();
    context.moveTo(x1,y1);
    context.lineTo(x2,y2);
    context.stroke();
  }
  for (const [index, track] of tracks.entries()) {
    const top = index * 61 + 4;
    const bottom = top + 52;
    const y = (value) => bottom - (value - track.min) / (track.max - track.min) * 44;
    context.fillStyle = color("--ink-secondary");
    context.font = "10px monospace";
    context.fillText(track.label, 0, top + 10);
    context.fillText(track.max, 0, top + 25);
    context.fillText(track.min, 0, bottom);
    line(84, bottom, width, bottom, "--rule");
    let previous = null;
    market.forEach((day, i) => {
      const value = day[track.key];
      const left = x(i);
      if (value === null) {
        for (let offset = -9; offset <= 7; offset += 4) {
          line(left + offset, bottom - 2, left + offset + 4, bottom - 8, "--control-border");
        }
        previous = null;
        return;
      }
      const valueY = y(value);
      context.fillStyle = color(track.token);
      if (track.key === "price") {
        if (previous) line(previous[0], previous[1], left, valueY, track.token);
        context.fillRect(left - 2, valueY - 2, 4, 4);
        previous = [left, valueY];
      } else if (track.key === "mentions" && value > 0) {
        context.fillRect(left - 9, valueY, 18, bottom - valueY);
      } else {
        context.fillText(value > 0 ? "+" : value < 0 ? "−" : "0", left - 3, valueY - 3);
      }
    });
  }
  const annotationIndex = market.findIndex((day) => day.highlight);
  if (selectedDate !== annotationIndex) line(x(annotationIndex), 0, x(annotationIndex), height, "--annotation");
  line(x(selectedDate), 0, x(selectedDate), height, selectedDate === annotationIndex ? "--annotation" : "--attention");
}

function selectDate(index) {
  selectedDate = index;
  const day = market[index];
  [...dates.children].forEach((button, i) => button.setAttribute("aria-pressed", String(i === index)));
  const price = day.price === null ? "price unavailable" : `$${day.price.toFixed(2)} observed`;
  const sentiment = day.sentiment === null ? "sentiment unavailable" : `sentiment ${day.sentiment > 0 ? "+" : ""}${day.sentiment.toFixed(2)}`;
  byId("day-reading").textContent = `${day.date} · ${price} · ${day.mentions.toLocaleString("en-US")} mentions · ${sentiment}`;
  draw();
}

market.forEach((day, index) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = day.date;
  button.onclick = () => selectDate(index);
  if (day.highlight) {
    button.className = "mark";
    button.setAttribute("aria-label", `${day.date}, agent highlight`);
    button.setAttribute("aria-controls", "note");
  }
  dates.append(button);
});
byId("open-note").onclick = () => {
  selectDate(market.findIndex((day) => day.highlight));
  byId("note").focus();
};
selectDate(selectedDate);
window.addEventListener("resize", draw);
