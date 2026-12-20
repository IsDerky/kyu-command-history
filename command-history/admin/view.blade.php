<p>Author: <code>{author}</code> | Version <code>{version}</code> | Identifier: <code>{identifier}</code></p>
<div class="box box-info">
  <div class="box-body">
    <p>
      Adds a history button to the right of the console input. Users with the <code>activity.read</code> permission
      see the commands of every user, with who ran each one and when, taken from the server's activity log
      (<code>server:console.command</code>). Wings reports activity to the panel up to a minute late, so commands sent
      from the same browser show up straight away as pending until then, and stay marked as not in the activity log if
      it never arrives.
    </p>
    <p>
      Users without <code>activity.read</code> see the history their own browser keeps, the same one the console uses
      for the arrow keys. There is nothing to configure.
    </p>
  </div>
</div>
