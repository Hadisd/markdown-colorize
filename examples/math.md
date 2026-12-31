# Math

Inline math such as $E = mc^2$ and $\alpha + \beta = \gamma$ sits in the text. Prices like $5 and $6 stay text.

$$
\int_0^\infty e^{-x^2}\,dx = \frac{\sqrt{\pi}}{2}
$$

```math
\sum_{k=1}^{n} k = \frac{n(n+1)}{2}
```

LaTeX's own marks work too: \(x^2\) in a line, and

\[
\det A = ad - bc
\]

on lines of its own. Escaped brackets such as \[1\] and \(see below\) stay text.

## Chemistry

$$
\ce{2H2 + O2 ->[\Delta] 2H2O} \qquad \ce{SO4^2- + Ba^2+ -> BaSO4 v}
$$

## Numbers and units

The speed of light is $\qty{299792458}{\metre\per\second}$, a bond is $\SI{1.54}{\angstrom}$ long, and
$\num{6.022e23}$ of them make a mole. It is $\qty{25}{\degreeCelsius}$ and the angle is $\ang{104;30}$.

## Physics

$$
i\hbar \pdv{t} \ket{\psi} = \hat{H} \ket{\psi} \qquad
\ev{A}{\psi} = \int \psi^* A \psi \dd{x} \qquad
\curl \vb{E} = -\pdv{\vb{B}}{t}
$$

$$
\qty(\frac{a}{b}) \quad \abs{x} \quad \norm{\vb{v}} \quad \comm{x}{p} = i\hbar \quad \eval{x^2}_0^1 \quad \mqty(a & b \\ c & d)
$$

## Your own commands

A command defined in one formula works in all that follow.

$$
\newcommand{\RR}{\mathbb{R}}
\newcommand{\inner}[2]{\left\langle #1, #2 \right\rangle}
$$

For $u, v \in \RR^n$ the product is $\inner{u}{v}$.

## Numbered equations

$$
\begin{align}
a &= b + c \label{eq:sum} \\
d &= e \cdot f \label{eq:product}
\end{align}
$$

From \eqref{eq:sum} and \eqref{eq:product} all else follows. Click a number to go there.

## A mistake

$\frac{1}{$ is not valid.

The same source as LaTeX code:

```latex
\begin{equation}
  \nabla \times \mathbf{B} = \mu_0 \mathbf{J}
\end{equation}
```
