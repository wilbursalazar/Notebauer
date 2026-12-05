#import "@preview/cetz-plot:0.1.4": plot as base
#import base: *
#let kgrays = (luma(0%), luma(38%), luma(58%), luma(72%))
#let kdashes = ("solid", "dashed", "dotted", "dash-dotted")
#let kstyle(i) = (stroke: (paint: kgrays.at(calc.rem(i, 4)), dash: kdashes.at(calc.rem(i, 4)), thickness: 0.8pt), fill: kgrays.at(calc.rem(i, 4)).lighten(70%))
#let plot(..args) = base.plot(plot-style: kstyle, mark-style: kstyle, ..args)
