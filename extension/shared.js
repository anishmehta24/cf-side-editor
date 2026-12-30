const LANGS = {
  cpp: {
    label: "C++20", mode: "text/x-c++src", submit: ["89", "91", "54"],
    template: `#include <bits/stdc++.h>
using namespace std;

void solve() {
    
}

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);

    int t = 1;
    // cin >> t;
    while (t--) solve();
}
`,
  },
  python: {
    label: "Python 3", mode: "text/x-python", submit: ["70", "31", "41"],
    template: `import sys
input = sys.stdin.readline


def solve():
    pass


solve()
`,
  },
  java: {
    label: "Java", mode: "text/x-java", submit: ["87", "36"],
    template: `import java.util.*;
import java.io.*;

public class Main {
    public static void main(String[] args) throws IOException {
        Scanner in = new Scanner(System.in);
        
    }
}
`,
  },
};

// Works out the problem and its submit page from the address.
function parseProblem(path) {
  let m = path.match(/^\/problemset\/problem\/(\d+)\/(\w+)/);
  if (m) return { contest: m[1], index: m[2], submit: "/problemset/submit" };
  m = path.match(/^((?:\/group\/\w+)?\/(?:contest|gym)\/(\d+))\/problem\/(\w+)/);
  if (m) return { contest: m[2], index: m[3], submit: `${m[1]}/submit` };
  return null;
}
